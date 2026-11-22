import type { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { COURSE_ERRORS } from '../src/courses/courses.error-codes.js';
import { CURRICULUM_ERRORS } from '../src/courses/curriculum/curriculum.error-codes.js';
import { createE2eApp } from './setup/app.js';
import {
  bearer,
  loginForToken,
  seedVerifiedUser,
  truncateForAuthorization,
} from './setup/authorization.js';
import { clearAuthKeys } from './setup/redis.js';

const PASSWORD = 'Str0ngPassw';

describe('Course curriculum (e2e)', () => {
  let app: INestApplication<App>;
  let dataSource: DataSource;
  let creatorToken: string;
  let otherCreatorToken: string;
  let regularToken: string;

  const suffix = randomUUID().slice(0, 8);
  const creatorEmail = `curriculum_creator_${suffix}@example.com`;
  const otherCreatorEmail = `curriculum_other_${suffix}@example.com`;
  const regularEmail = `curriculum_regular_${suffix}@example.com`;

  beforeAll(async () => {
    app = await createE2eApp();
    dataSource = app.get(DataSource);

    await truncateForAuthorization(dataSource);
    await resetCurriculumTables(dataSource);

    await seedVerifiedUser(dataSource, {
      email: creatorEmail,
      username: `curriculum_creator_${suffix}`,
      password: PASSWORD,
      isContentCreator: true,
    });
    await seedVerifiedUser(dataSource, {
      email: otherCreatorEmail,
      username: `curriculum_other_${suffix}`,
      password: PASSWORD,
      isContentCreator: true,
    });
    await seedVerifiedUser(dataSource, {
      email: regularEmail,
      username: `curriculum_regular_${suffix}`,
      password: PASSWORD,
    });

    creatorToken = await loginForToken(app, creatorEmail, PASSWORD);
    otherCreatorToken = await loginForToken(app, otherCreatorEmail, PASSWORD);
    regularToken = await loginForToken(app, regularEmail, PASSWORD);
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    await resetCurriculumTables(dataSource);
    await clearAuthKeys();
  });

  it('builds an ordered curriculum and withholds private content until publication', async () => {
    const course = await createCourse(app, creatorToken, {
      title: 'Curriculum course',
      slug: 'curriculum-course',
    });

    const intro = await createSection(app, creatorToken, course.id, 'Intro');
    expect(intro).toMatchObject({
      courseId: course.id,
      title: 'Intro',
      position: 1,
      lessons: [],
    });

    const advanced = await createSection(
      app,
      creatorToken,
      course.id,
      'Advanced',
    );
    expect(advanced.position).toBe(2);

    const setupLesson = await createLesson(
      app,
      creatorToken,
      course.id,
      intro.id,
      {
        title: 'Setting up',
        description: 'Install the tools.',
        videoUrl: 'https://videos.example.com/setup.mp4',
        durationSeconds: 300,
      },
    );
    expect(setupLesson).toMatchObject({
      sectionId: intro.id,
      position: 1,
      isPreview: false,
      durationSeconds: 300,
    });

    const previewLesson = await createLesson(
      app,
      creatorToken,
      course.id,
      intro.id,
      {
        title: 'Tour',
        videoUrl: 'https://videos.example.com/tour.mp4',
        durationSeconds: 500,
        isPreview: true,
      },
    );
    expect(previewLesson.position).toBe(2);

    await createLesson(app, creatorToken, course.id, advanced.id, {
      title: 'Going deep',
    });

    const ownerView = await request(app.getHttpServer())
      .get(`/courses/${course.id}/curriculum`)
      .set(bearer(creatorToken))
      .expect(200);
    expect(
      ownerView.body.data.sections.map(
        (section: { title: string }) => section.title,
      ),
    ).toEqual(['Intro', 'Advanced']);
    expect(ownerView.body.data.totalLessons).toBe(3);
    expect(ownerView.body.data.totalDurationSeconds).toBe(800);
    expect(ownerView.body.data.sections[0].lessons[0].videoUrl).toBe(
      'https://videos.example.com/setup.mp4',
    );

    const draftAnonymous = await request(app.getHttpServer())
      .get(`/courses/${course.id}/curriculum`)
      .expect(404);
    expect(draftAnonymous.body.error.code).toBe(COURSE_ERRORS.courseNotFound);

    await request(app.getHttpServer())
      .patch(`/courses/${course.id}`)
      .set(bearer(creatorToken))
      .send({ status: 'published' })
      .expect(200);

    const anonymous = await request(app.getHttpServer())
      .get(`/courses/${course.id}/curriculum`)
      .expect(200);
    expect(anonymous.body.data.totalLessons).toBe(3);
    expect(anonymous.body.data.sections[0].lessons[0]).toMatchObject({
      title: 'Setting up',
      videoUrl: null,
    });
    expect(anonymous.body.data.sections[0].lessons[1]).toMatchObject({
      title: 'Tour',
      isPreview: true,
      videoUrl: 'https://videos.example.com/tour.mp4',
    });

    const otherAuthenticated = await request(app.getHttpServer())
      .get(`/courses/${course.id}/curriculum`)
      .set(bearer(otherCreatorToken))
      .expect(200);
    expect(otherAuthenticated.body.data.sections[0].lessons[0].videoUrl).toBe(
      null,
    );

    await request(app.getHttpServer())
      .patch(`/courses/${course.id}`)
      .set(bearer(creatorToken))
      .send({ visibility: 'private' })
      .expect(200);
    await request(app.getHttpServer())
      .get(`/courses/${course.id}/curriculum`)
      .expect(404);

    await request(app.getHttpServer())
      .get(`/courses/${randomUUID()}/curriculum`)
      .expect(404);
    await request(app.getHttpServer())
      .get('/courses/not-a-uuid/curriculum')
      .expect(400);
  });

  it('reorders sections and lessons and rejects incomplete payloads', async () => {
    const course = await createCourse(app, creatorToken, {
      title: 'Ordering course',
      slug: 'ordering-course',
    });

    const first = await createSection(app, creatorToken, course.id, 'First');
    const second = await createSection(app, creatorToken, course.id, 'Second');
    const third = await createSection(app, creatorToken, course.id, 'Third');

    const reordered = await request(app.getHttpServer())
      .put(`/courses/${course.id}/sections/order`)
      .set(bearer(creatorToken))
      .send({ sectionIds: [third.id, first.id, second.id] })
      .expect(200);
    expect(
      reordered.body.data.sections.map(
        (section: { id: string; position: number }) => [
          section.id,
          section.position,
        ],
      ),
    ).toEqual([
      [third.id, 1],
      [first.id, 2],
      [second.id, 3],
    ]);

    const lessonA = await createLesson(app, creatorToken, course.id, first.id, {
      title: 'Lesson A',
    });
    const lessonB = await createLesson(app, creatorToken, course.id, first.id, {
      title: 'Lesson B',
    });

    const lessonsReordered = await request(app.getHttpServer())
      .put(`/courses/${course.id}/sections/${first.id}/lessons/order`)
      .set(bearer(creatorToken))
      .send({ lessonIds: [lessonB.id, lessonA.id] })
      .expect(200);
    expect(
      lessonsReordered.body.data.sections[1].lessons.map(
        (lesson: { id: string; position: number }) => [
          lesson.id,
          lesson.position,
        ],
      ),
    ).toEqual([
      [lessonB.id, 1],
      [lessonA.id, 2],
    ]);

    const incomplete = await request(app.getHttpServer())
      .put(`/courses/${course.id}/sections/order`)
      .set(bearer(creatorToken))
      .send({ sectionIds: [third.id, first.id] })
      .expect(400);
    expect(incomplete.body.error.code).toBe(CURRICULUM_ERRORS.orderMismatch);

    const duplicated = await request(app.getHttpServer())
      .put(`/courses/${course.id}/sections/order`)
      .set(bearer(creatorToken))
      .send({ sectionIds: [third.id, third.id, first.id] })
      .expect(400);
    expect(duplicated.body.error.code).toBe('validation_failed');

    const unknown = await request(app.getHttpServer())
      .put(`/courses/${course.id}/sections/order`)
      .set(bearer(creatorToken))
      .send({ sectionIds: [third.id, first.id, randomUUID()] })
      .expect(400);
    expect(unknown.body.error.code).toBe(CURRICULUM_ERRORS.orderMismatch);
  });

  it('enforces content-creator and course ownership rules', async () => {
    const course = await createCourse(app, creatorToken, {
      title: 'Owned course',
      slug: 'owned-course',
    });
    const section = await createSection(app, creatorToken, course.id, 'Owned');

    const regularDenied = await request(app.getHttpServer())
      .post(`/courses/${course.id}/sections`)
      .set(bearer(regularToken))
      .send({ title: 'Blocked' })
      .expect(403);
    expect(regularDenied.body.error.code).toBe(
      COURSE_ERRORS.contentCreatorRequired,
    );

    const outsiderDenied = await request(app.getHttpServer())
      .post(`/courses/${course.id}/sections`)
      .set(bearer(otherCreatorToken))
      .send({ title: 'Blocked' })
      .expect(403);
    expect(outsiderDenied.body.error.code).toBe(COURSE_ERRORS.courseForbidden);

    await request(app.getHttpServer())
      .post(`/courses/${course.id}/sections`)
      .expect(401);

    const unknownCourse = await request(app.getHttpServer())
      .post(`/courses/${randomUUID()}/sections`)
      .set(bearer(creatorToken))
      .send({ title: 'Nowhere' })
      .expect(404);
    expect(unknownCourse.body.error.code).toBe(COURSE_ERRORS.courseNotFound);

    const otherCourse = await createCourse(app, otherCreatorToken, {
      title: 'Other course',
      slug: 'other-course',
    });
    const foreignSection = await createSection(
      app,
      otherCreatorToken,
      otherCourse.id,
      'Foreign',
    );

    const crossCourse = await request(app.getHttpServer())
      .patch(`/courses/${course.id}/sections/${foreignSection.id}`)
      .set(bearer(creatorToken))
      .send({ title: 'Hijack' })
      .expect(404);
    expect(crossCourse.body.error.code).toBe(CURRICULUM_ERRORS.sectionNotFound);

    const foreignLessons = await request(app.getHttpServer())
      .put(`/courses/${course.id}/sections/${foreignSection.id}/lessons/order`)
      .set(bearer(creatorToken))
      .send({ lessonIds: [] })
      .expect(404);
    expect(foreignLessons.body.error.code).toBe(
      CURRICULUM_ERRORS.sectionNotFound,
    );

    const ownRename = await request(app.getHttpServer())
      .patch(`/courses/${course.id}/sections/${section.id}`)
      .set(bearer(creatorToken))
      .send({ title: 'Renamed' })
      .expect(200);
    expect(ownRename.body.data.title).toBe('Renamed');
  });

  it('updates lessons and cascades lesson deletion from sections', async () => {
    const course = await createCourse(app, creatorToken, {
      title: 'Deletion course',
      slug: 'deletion-course',
    });
    const section = await createSection(
      app,
      creatorToken,
      course.id,
      'Section',
    );
    const lesson = await createLesson(
      app,
      creatorToken,
      course.id,
      section.id,
      {
        title: 'Original',
        videoUrl: 'https://videos.example.com/original.mp4',
        isPreview: true,
      },
    );

    const updated = await request(app.getHttpServer())
      .patch(
        `/courses/${course.id}/sections/${section.id}/lessons/${lesson.id}`,
      )
      .set(bearer(creatorToken))
      .send({
        title: 'Updated',
        videoUrl: 'https://videos.example.com/updated.mp4',
        durationSeconds: 120,
        isPreview: false,
      })
      .expect(200);
    expect(updated.body.data).toMatchObject({
      title: 'Updated',
      videoUrl: 'https://videos.example.com/updated.mp4',
      durationSeconds: 120,
      isPreview: false,
    });

    await request(app.getHttpServer())
      .delete(
        `/courses/${course.id}/sections/${section.id}/lessons/${lesson.id}`,
      )
      .set(bearer(creatorToken))
      .expect(200);

    const empty = await request(app.getHttpServer())
      .get(`/courses/${course.id}/curriculum`)
      .set(bearer(creatorToken))
      .expect(200);
    expect(empty.body.data.totalLessons).toBe(0);

    const restored = await createLesson(
      app,
      creatorToken,
      course.id,
      section.id,
      { title: 'Cascade me' },
    );

    await request(app.getHttpServer())
      .delete(`/courses/${course.id}/sections/${section.id}`)
      .set(bearer(creatorToken))
      .expect(200);

    const remaining = await dataSource.query<{ count: string }[]>(
      'SELECT COUNT(*)::int AS count FROM lessons WHERE id = $1',
      [restored.id],
    );
    expect(remaining[0].count).toBe(0);

    await request(app.getHttpServer())
      .delete(`/courses/${course.id}/sections/${section.id}`)
      .set(bearer(creatorToken))
      .expect(404);
  });

  it('validates section and lesson payloads', async () => {
    const course = await createCourse(app, creatorToken, {
      title: 'Validation course',
      slug: 'validation-course',
    });
    const section = await createSection(app, creatorToken, course.id, 'Valid');

    const blankTitle = await request(app.getHttpServer())
      .post(`/courses/${course.id}/sections`)
      .set(bearer(creatorToken))
      .send({ title: '   ' })
      .expect(400);
    expect(blankTitle.body.error.code).toBe('validation_failed');

    const longTitle = await request(app.getHttpServer())
      .post(`/courses/${course.id}/sections/${section.id}/lessons`)
      .set(bearer(creatorToken))
      .send({ title: 'a'.repeat(201) })
      .expect(400);
    expect(longTitle.body.error.code).toBe('validation_failed');

    const badUrl = await request(app.getHttpServer())
      .post(`/courses/${course.id}/sections/${section.id}/lessons`)
      .set(bearer(creatorToken))
      .send({ title: 'Bad URL', videoUrl: 'ftp://example.com/video.mp4' })
      .expect(400);
    expect(badUrl.body.error.code).toBe('validation_failed');

    const negativeDuration = await request(app.getHttpServer())
      .post(`/courses/${course.id}/sections/${section.id}/lessons`)
      .set(bearer(creatorToken))
      .send({ title: 'Bad duration', durationSeconds: -1 })
      .expect(400);
    expect(negativeDuration.body.error.code).toBe('validation_failed');

    const nonBooleanPreview = await request(app.getHttpServer())
      .post(`/courses/${course.id}/sections/${section.id}/lessons`)
      .set(bearer(creatorToken))
      .send({ title: 'Bad preview', isPreview: 'yes' })
      .expect(400);
    expect(nonBooleanPreview.body.error.code).toBe('validation_failed');
  });
});

/** Creates a course through the owner API and returns its view. */
async function createCourse(
  app: INestApplication<App>,
  token: string,
  payload: Record<string, unknown>,
): Promise<{ id: string; [key: string]: unknown }> {
  const response = await request(app.getHttpServer())
    .post('/courses')
    .set(bearer(token))
    .send(payload)
    .expect(201);
  return response.body.data;
}

/** Appends a section through the curriculum API. */
async function createSection(
  app: INestApplication<App>,
  token: string,
  courseId: string,
  title: string,
): Promise<{ id: string; position: number; [key: string]: unknown }> {
  const response = await request(app.getHttpServer())
    .post(`/courses/${courseId}/sections`)
    .set(bearer(token))
    .send({ title })
    .expect(201);
  return response.body.data;
}

/** Appends a lesson through the curriculum API. */
async function createLesson(
  app: INestApplication<App>,
  token: string,
  courseId: string,
  sectionId: string,
  payload: Record<string, unknown>,
): Promise<{ id: string; position: number; [key: string]: unknown }> {
  const response = await request(app.getHttpServer())
    .post(`/courses/${courseId}/sections/${sectionId}/lessons`)
    .set(bearer(token))
    .send(payload)
    .expect(201);
  return response.body.data;
}

/** Truncates the course/curriculum tables without touching seeded accounts. */
async function resetCurriculumTables(dataSource: DataSource): Promise<void> {
  await dataSource.query(
    'TRUNCATE TABLE lessons, course_sections, course_catalogs, courses, catalogs, audit_logs CASCADE',
  );
}
