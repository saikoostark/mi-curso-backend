import { ApiProperty } from '@nestjs/swagger';
import type { MediaAsset } from '../../media/media.entity.js';
import type { CourseSection } from './course-section.entity.js';
import type { LessonAttachment } from './lesson-attachment.entity.js';
import type { Lesson } from './lesson.entity.js';

/** Where a lesson's video lives. `managed` arrives with the private HLS pipeline. */
export const VIDEO_SOURCES = ['managed', 'external'] as const;

/** Explicit lesson video source kind. */
export type VideoSource = (typeof VIDEO_SOURCES)[number];

/**
 * Why a lesson is (not) watchable for this caller.
 *
 * - `unlocked`  — the URL/session may be opened.
 * - `locked`    — an enrollment or purchase is required first.
 * - `unavailable` — the lesson has no video at all.
 * - `insecure`  — access exists, but the external host cannot enforce
 *   entitlement, so playback is denied until the lesson uses a managed asset.
 */
export const VIDEO_ACCESS_STATES = [
  'unlocked',
  'locked',
  'unavailable',
  'insecure',
] as const;

/** Explicit lesson video access state. */
export type VideoAccessState = (typeof VIDEO_ACCESS_STATES)[number];

/**
 * The caller's access outcome for one course's curriculum, resolved once by
 * `CurriculumService` from the course viewer state.
 */
export interface LessonAccessContext {
  /** Owner or superuser: sees every URL regardless of commerce rules. */
  isManager: boolean;
  /** Active enrollment (or manager): may open non-preview lessons. */
  canViewContent: boolean;
  /** The course charges a price, so external lessons are deniable. */
  isPaid: boolean;
}

/** Access context used by owner-facing write responses (always full access). */
export const MANAGER_ACCESS: LessonAccessContext = {
  isManager: true,
  canViewContent: true,
  isPaid: false,
};

/** Public representation of one image/file attached to a lesson. */
export class LessonAttachmentView {
  @ApiProperty({
    format: 'uuid',
    example: '5f1a1e2a-2a5b-4f0e-9f1a-2a5b4f0e9f1a',
  })
  id: string;

  @ApiProperty({ enum: ['video', 'image', 'file'], example: 'image' })
  kind: MediaAsset['kind'];

  @ApiProperty({ example: 'starter-files.zip' })
  name: string;

  @ApiProperty({ example: 'application/zip' })
  mimeType: string;

  @ApiProperty({ example: 204800 })
  sizeBytes: number;

  @ApiProperty({
    type: String,
    nullable: true,
    example: 'http://127.0.0.1:8888/buckets/app/raw/abc.zip',
    description: 'Download URL; withheld while the lesson is locked.',
  })
  url: string | null;
}

/** Public representation of one lesson. */
export class LessonView {
  @ApiProperty({
    format: 'uuid',
    example: '3f1a1e2a-2a5b-4f0e-9f1a-2a5b4f0e9f1a',
  })
  id: string;

  @ApiProperty({
    format: 'uuid',
    example: '2f1a1e2a-2a5b-4f0e-9f1a-2a5b4f0e9f1a',
  })
  sectionId: string;

  @ApiProperty({ example: 'Setting up the project' })
  title: string;

  @ApiProperty({
    type: String,
    nullable: true,
    example: 'Create the NestJS project and wire Postgres.',
  })
  description: string | null;

  @ApiProperty({
    example: true,
    description: 'Whether the lesson references any video at all.',
  })
  hasVideo: boolean;

  @ApiProperty({
    enum: VIDEO_SOURCES,
    type: String,
    nullable: true,
    example: 'external',
    description: 'Where the video lives; null when the lesson has none.',
  })
  videoSource: VideoSource | null;

  @ApiProperty({
    enum: VIDEO_ACCESS_STATES,
    example: 'unlocked',
    description:
      'Why the lesson is watchable or not for this caller (locked, unavailable or insecure lessons never expose a URL).',
  })
  videoAccess: VideoAccessState;

  @ApiProperty({
    type: String,
    nullable: true,
    description:
      'Playable URL. Present only when videoSource is external and videoAccess is unlocked.',
    example: 'https://videos.example.com/lessons/setup.mp4',
  })
  videoUrl: string | null;

  @ApiProperty({
    format: 'uuid',
    nullable: true,
    description:
      'Managed video asset id; null when the lesson uses an external URL or no video.',
  })
  videoAssetId: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    example: 'http://127.0.0.1:8888/buckets/app/hls/abc/poster.jpg',
    description:
      'Lesson thumbnail: the uploaded image when set, else the poster cut from the managed video. Null when the lesson has neither.',
  })
  thumbnailUrl: string | null;

  @ApiProperty({
    type: Number,
    nullable: true,
    example: 420,
    description: 'Lesson length in seconds; null when unknown.',
  })
  durationSeconds: number | null;

  @ApiProperty({
    example: false,
    description: 'Preview lessons expose their video URL to anonymous readers.',
  })
  isPreview: boolean;

  @ApiProperty({
    type: [LessonAttachmentView],
    description:
      'Images and files attached to the lesson, oldest first. URLs are withheld while the lesson is locked.',
  })
  attachments: LessonAttachmentView[];

  @ApiProperty({ example: 1, description: '1-based position in the section.' })
  position: number;

  @ApiProperty({ format: 'date-time', example: '2026-01-01T00:00:00.000Z' })
  createdAt: string;

  @ApiProperty({ format: 'date-time', example: '2026-01-01T00:00:00.000Z' })
  updatedAt: string;
}

/** Public representation of one ordered section with its lessons. */
export class SectionView {
  @ApiProperty({
    format: 'uuid',
    example: '2f1a1e2a-2a5b-4f0e-9f1a-2a5b4f0e9f1a',
  })
  id: string;

  @ApiProperty({
    format: 'uuid',
    example: '1f1a1e2a-2a5b-4f0e-9f1a-2a5b4f0e9f1a',
  })
  courseId: string;

  @ApiProperty({ example: 'Getting started' })
  title: string;

  @ApiProperty({ example: 1, description: '1-based position in the course.' })
  position: number;

  @ApiProperty({
    type: [LessonView],
    description: 'Lessons in position order.',
  })
  lessons: LessonView[];

  @ApiProperty({ format: 'date-time', example: '2026-01-01T00:00:00.000Z' })
  createdAt: string;

  @ApiProperty({ format: 'date-time', example: '2026-01-01T00:00:00.000Z' })
  updatedAt: string;
}

/** Full curriculum of one course. */
export class CurriculumView {
  @ApiProperty({
    format: 'uuid',
    example: '1f1a1e2a-2a5b-4f0e-9f1a-2a5b4f0e9f1a',
  })
  courseId: string;

  @ApiProperty({
    type: [SectionView],
    description: 'Sections and lessons in position order.',
  })
  sections: SectionView[];

  @ApiProperty({ example: 12 })
  totalLessons: number;

  @ApiProperty({
    example: 5400,
    description: 'Sum of the known lesson durations, in seconds.',
  })
  totalDurationSeconds: number;
}

/**
 * Poster the transcoder cuts from a managed video, next to its master playlist.
 *
 * @param playbackUrl - Public HLS master playlist URL, or null.
 * @returns The poster URL, or null when the playlist is missing/not a master.
 */
export function posterUrlFor(playbackUrl: string | null): string | null {
  if (!playbackUrl || !playbackUrl.endsWith('/master.m3u8')) {
    return null;
  }
  return `${playbackUrl.slice(0, -'/master.m3u8'.length)}/poster.jpg`;
}

/**
 * Resolves the explicit access state for one lesson.
 *
 * A video URL is only ever disclosed when the state is `unlocked`. Free-course
 * enrollees may play external lessons; on a paid course, an external
 * non-preview lesson is `insecure` because the external host cannot enforce the
 * entitlement — it needs a managed asset before paid viewers can watch it.
 *
 * @param lesson - Persisted lesson row.
 * @param access - Caller access context for the course.
 * @returns The access state and whether the URL may be exposed.
 */
function lessonVideoState(
  lesson: Lesson,
  access: LessonAccessContext,
  assets: Map<string, MediaAsset>,
): { source: VideoSource | null; state: VideoAccessState; showUrl: boolean } {
  if (lesson.videoAssetId) {
    // Managed HLS asset: the backend owns the bytes, so entitlement rules can
    // be applied to paid courses without the `insecure` compromise.
    const asset = assets.get(lesson.videoAssetId);
    if (!asset?.playbackUrl) {
      return { source: 'managed', state: 'unavailable', showUrl: false };
    }
    if (lesson.isPreview || access.isManager || access.canViewContent) {
      return { source: 'managed', state: 'unlocked', showUrl: true };
    }
    return { source: 'managed', state: 'locked', showUrl: false };
  }

  if (!lesson.videoUrl) {
    return { source: null, state: 'unavailable', showUrl: false };
  }

  const source: VideoSource = 'external';

  if (lesson.isPreview || access.isManager) {
    return { source, state: 'unlocked', showUrl: true };
  }
  if (!access.canViewContent) {
    return { source, state: 'locked', showUrl: false };
  }
  if (access.isPaid) {
    return { source, state: 'insecure', showUrl: false };
  }
  return { source, state: 'unlocked', showUrl: true };
}

/**
 * Maps a lesson row to its public view.
 *
 * @param lesson - Persisted lesson row.
 * @param access - Caller access context for the course.
 * @returns The lesson view.
 */
export function toLessonView(
  lesson: Lesson,
  access: LessonAccessContext,
  attachments: LessonAttachment[] = [],
  assets: Map<string, MediaAsset> = new Map(),
): LessonView {
  const video = lessonVideoState(lesson, access, assets);
  const canSeeFiles =
    access.isManager || access.canViewContent || lesson.isPreview;
  const videoUrl = lesson.videoAssetId
    ? (assets.get(lesson.videoAssetId)?.playbackUrl ?? null)
    : lesson.videoUrl;

  return {
    id: lesson.id,
    sectionId: lesson.sectionId,
    title: lesson.title,
    description: lesson.description,
    hasVideo: lesson.videoAssetId !== null || lesson.videoUrl !== null,
    videoSource: video.source,
    videoAccess: video.state,
    videoUrl: video.showUrl ? videoUrl : null,
    videoAssetId: lesson.videoAssetId,
    thumbnailUrl:
      lesson.thumbnailUrl ??
      posterUrlFor(assets.get(lesson.videoAssetId ?? '')?.playbackUrl ?? null),
    durationSeconds: lesson.durationSeconds,
    isPreview: lesson.isPreview,
    attachments: attachments.flatMap((attachment) => {
      const asset = assets.get(attachment.mediaAssetId);
      if (!asset) {
        return [];
      }
      return [
        {
          id: attachment.id,
          kind: asset.kind,
          name: asset.originalName,
          mimeType: asset.mimeType,
          sizeBytes: asset.sizeBytes,
          url: canSeeFiles ? asset.publicUrl : null,
        },
      ];
    }),
    position: lesson.position,
    createdAt: lesson.createdAt.toISOString(),
    updatedAt: lesson.updatedAt.toISOString(),
  };
}

/**
 * Maps a section and its lessons to the public view.
 *
 * @param section - Persisted section row.
 * @param lessons - Lessons of that section, already ordered.
 * @param access - Caller access context for the course.
 * @returns The section view.
 */
export function toSectionView(
  section: CourseSection,
  lessons: Lesson[],
  access: LessonAccessContext,
  attachmentsByLesson: Map<string, LessonAttachment[]> = new Map(),
  assets: Map<string, MediaAsset> = new Map(),
): SectionView {
  return {
    id: section.id,
    courseId: section.courseId,
    title: section.title,
    position: section.position,
    lessons: lessons.map((lesson) =>
      toLessonView(
        lesson,
        access,
        attachmentsByLesson.get(lesson.id) ?? [],
        assets,
      ),
    ),
    createdAt: section.createdAt.toISOString(),
    updatedAt: section.updatedAt.toISOString(),
  };
}

/**
 * Builds the full curriculum view from ordered sections and lessons.
 *
 * @param courseId - Course id.
 * @param sections - Sections in position order.
 * @param lessonsBySection - Lessons keyed by section id, already ordered.
 * @param access - Caller access context for the course.
 * @returns The curriculum view with aggregate counts.
 */
export function toCurriculumView(
  courseId: string,
  sections: CourseSection[],
  lessonsBySection: Map<string, Lesson[]>,
  access: LessonAccessContext,
  attachmentsByLesson: Map<string, LessonAttachment[]> = new Map(),
  assets: Map<string, MediaAsset> = new Map(),
): CurriculumView {
  const views = sections.map((section) =>
    toSectionView(
      section,
      lessonsBySection.get(section.id) ?? [],
      access,
      attachmentsByLesson,
      assets,
    ),
  );

  let totalLessons = 0;
  let totalDurationSeconds = 0;
  for (const section of views) {
    totalLessons += section.lessons.length;
    for (const lesson of section.lessons) {
      totalDurationSeconds += lesson.durationSeconds ?? 0;
    }
  }

  return { courseId, sections: views, totalLessons, totalDurationSeconds };
}
