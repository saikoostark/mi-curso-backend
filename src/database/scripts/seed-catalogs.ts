import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { Catalog } from '../../courses/catalogs/catalog.entity.js';
import { buildDataSourceOptions } from '../data-source-options.js';

/**
 * Seeds a large, deeply nested catalog tree for manual exploration.
 *
 * The tree spans eight broad fields and nests up to five levels, so the public
 * `/catalogs` tree, the admin catalog picker and the `catalogId` course filter
 * all have realistic data to work with. Slugs are derived from the full path
 * and are globally unique; an existing slug is skipped, which makes re-runs
 * safe and lets you extend the tree without duplicating nodes.
 *
 * Run with `npm run seed-catalogs`.
 */

interface SeedNode {
  name: string;
  description?: string;
  children?: SeedNode[];
}

const TREE: SeedNode[] = [
  {
    name: 'Software Development',
    description: 'Programming, engineering and shipping software.',
    children: [
      {
        name: 'Web Development',
        children: [
          {
            name: 'Frontend',
            children: [
              {
                name: 'React & Next.js',
                children: [
                  { name: 'Hooks & State' },
                  { name: 'Server Components' },
                  {
                    name: 'App Router',
                    children: [
                      { name: 'Server Actions' },
                      { name: 'Caching & Revalidation' },
                    ],
                  },
                ],
              },
              { name: 'Vue & Nuxt' },
              {
                name: 'CSS & Design Systems',
                children: [
                  { name: 'Tailwind CSS' },
                  { name: 'Tokens & Theming' },
                ],
              },
              { name: 'Accessibility' },
            ],
          },
          {
            name: 'Backend',
            children: [
              {
                name: 'Node.js & NestJS',
                children: [
                  { name: 'Modules & Dependency Injection' },
                  { name: 'Testing & Vitest' },
                  { name: 'GraphQL APIs' },
                ],
              },
              { name: 'Python & Django' },
              { name: 'Java & Spring' },
              { name: 'Go Services' },
            ],
          },
          {
            name: 'Full Stack Projects',
            children: [
              { name: 'SaaS Applications' },
              { name: 'Marketplaces' },
              { name: 'Dashboards' },
            ],
          },
        ],
      },
      {
        name: 'Mobile Development',
        children: [
          { name: 'iOS & Swift' },
          { name: 'Android & Kotlin' },
          { name: 'React Native & Flutter' },
        ],
      },
      {
        name: 'DevOps & Cloud',
        children: [
          {
            name: 'Containers',
            children: [
              { name: 'Docker' },
              {
                name: 'Kubernetes',
                children: [
                  { name: 'Deployments' },
                  { name: 'Helm Charts' },
                ],
              },
            ],
          },
          { name: 'CI/CD Pipelines' },
          {
            name: 'Cloud Providers',
            children: [
              { name: 'AWS' },
              { name: 'Google Cloud' },
              { name: 'Azure' },
            ],
          },
          { name: 'Observability' },
        ],
      },
      {
        name: 'Databases',
        children: [
          {
            name: 'Relational Databases',
            children: [
              {
                name: 'PostgreSQL',
                children: [
                  { name: 'Indexing' },
                  { name: 'Transactions' },
                  { name: 'Migrations' },
                ],
              },
              { name: 'MySQL' },
              { name: 'SQL Server' },
            ],
          },
          {
            name: 'NoSQL Databases',
            children: [
              { name: 'MongoDB' },
              { name: 'Redis' },
              { name: 'Cassandra' },
            ],
          },
          { name: 'Data Modeling' },
        ],
      },
      {
        name: 'Software Architecture',
        children: [
          { name: 'Domain-Driven Design' },
          { name: 'Microservices' },
          { name: 'Event-Driven Systems' },
        ],
      },
    ],
  },
  {
    name: 'Data & AI',
    description: 'Analytics, machine learning and data platforms.',
    children: [
      {
        name: 'Data Science',
        children: [
          { name: 'Python for Data' },
          { name: 'Statistics & Probability' },
          { name: 'Data Visualization' },
        ],
      },
      {
        name: 'Machine Learning',
        children: [
          { name: 'Supervised Learning' },
          {
            name: 'Deep Learning',
            children: [
              {
                name: 'Computer Vision',
                children: [
                  { name: 'CNN Architectures' },
                  { name: 'Object Detection' },
                ],
              },
              { name: 'Natural Language Processing' },
              { name: 'Generative Models' },
            ],
          },
          { name: 'MLOps' },
        ],
      },
      {
        name: 'Data Engineering',
        children: [
          { name: 'ETL & Pipelines' },
          { name: 'Data Warehousing' },
          { name: 'Streaming Data' },
        ],
      },
      {
        name: 'Artificial Intelligence',
        children: [
          { name: 'Prompt Engineering' },
          { name: 'AI Agents' },
          { name: 'AI Ethics' },
        ],
      },
    ],
  },
  {
    name: 'Design',
    description: 'Visual, product and interaction design.',
    children: [
      {
        name: 'UI/UX Design',
        children: [
          { name: 'User Research' },
          { name: 'Wireframing' },
          { name: 'Prototyping' },
          { name: 'Usability Testing' },
        ],
      },
      {
        name: 'Graphic Design',
        children: [
          { name: 'Branding' },
          { name: 'Typography' },
          { name: 'Illustration' },
        ],
      },
      {
        name: 'Motion Design',
        children: [
          { name: 'Animation Principles' },
          { name: 'After Effects' },
        ],
      },
      { name: 'Design Systems' },
    ],
  },
  {
    name: 'Business & Management',
    description: 'Building, running and growing organizations.',
    children: [
      {
        name: 'Entrepreneurship',
        children: [
          {
            name: 'Startup Fundamentals',
            children: [
              { name: 'Idea Validation' },
              { name: 'Minimum Viable Product' },
            ],
          },
          { name: 'Fundraising' },
          { name: 'Lean Methodology' },
        ],
      },
      {
        name: 'Product Management',
        children: [
          { name: 'Product Discovery' },
          { name: 'Roadmapping' },
          { name: 'Analytics & Metrics' },
        ],
      },
      {
        name: 'Marketing',
        children: [
          { name: 'SEO' },
          { name: 'Content Marketing' },
          { name: 'Paid Advertising' },
          { name: 'Email Marketing' },
        ],
      },
      {
        name: 'Finance',
        children: [
          { name: 'Accounting' },
          { name: 'Investing' },
          { name: 'Financial Modeling' },
        ],
      },
      {
        name: 'Operations',
        children: [
          { name: 'Project Management' },
          { name: 'Supply Chain' },
          { name: 'Customer Support' },
        ],
      },
    ],
  },
  {
    name: 'Personal Development',
    description: 'Habits, communication and leadership.',
    children: [
      { name: 'Productivity' },
      { name: 'Communication' },
      { name: 'Leadership' },
      { name: 'Career Growth' },
      { name: 'Negotiation' },
    ],
  },
  {
    name: 'Languages',
    description: 'Learn to speak, read and write new languages.',
    children: [
      {
        name: 'English',
        children: [
          { name: 'Grammar' },
          { name: 'Speaking & Pronunciation' },
          { name: 'Business English' },
        ],
      },
      {
        name: 'Spanish',
        children: [
          { name: 'Spanish for Beginners' },
          { name: 'Conversational Spanish' },
        ],
      },
      {
        name: 'Arabic',
        children: [
          { name: 'Modern Standard Arabic' },
          { name: 'Arabic Dialects' },
        ],
      },
      { name: 'French' },
      { name: 'German' },
    ],
  },
  {
    name: 'Health & Fitness',
    description: 'Training, nutrition and wellbeing.',
    children: [
      {
        name: 'Fitness Training',
        children: [
          { name: 'Strength Training' },
          { name: 'Cardio & Endurance' },
          { name: 'Mobility & Yoga' },
        ],
      },
      {
        name: 'Nutrition',
        children: [
          { name: 'Healthy Eating' },
          { name: 'Sports Nutrition' },
        ],
      },
      { name: 'Mental Health' },
      { name: 'Sleep & Recovery' },
    ],
  },
  {
    name: 'Creative Arts',
    description: 'Photography, music, video and writing.',
    children: [
      {
        name: 'Photography',
        children: [
          { name: 'Composition' },
          { name: 'Lighting' },
          { name: 'Photo Editing' },
        ],
      },
      {
        name: 'Music',
        children: [
          { name: 'Music Production' },
          { name: 'Music Theory' },
          { name: 'Mixing & Mastering' },
        ],
      },
      {
        name: 'Video',
        children: [
          { name: 'Video Editing' },
          { name: 'Cinematography' },
          { name: 'YouTube Creation' },
        ],
      },
      {
        name: 'Writing',
        children: [
          { name: 'Creative Writing' },
          { name: 'Copywriting' },
          { name: 'Technical Writing' },
        ],
      },
    ],
  },
];

/** Lowercases, strips accents and joins words with single dashes. */
function slugify(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 110);
}

async function main(): Promise<void> {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error('DATABASE_URL is not set. Run with --env-file=.env.');
  }

  const dataSource = new DataSource({
    ...buildDataSourceOptions(url),
    entities: [Catalog],
  });
  await dataSource.initialize();

  const catalogs = dataSource.getRepository(Catalog);
  let created = 0;
  let skipped = 0;

  async function insertNode(
    node: SeedNode,
    parent: Catalog | null,
    parentSlug: string,
  ): Promise<void> {
    const slug = parentSlug ? `${parentSlug}-${slugify(node.name)}` : slugify(node.name);
    let row = await catalogs.findOne({ where: { slug } });

    if (row) {
      skipped += 1;
    } else {
      row = await catalogs.save(
        catalogs.create({
          name: node.name,
          slug,
          description: node.description ?? null,
          parentId: parent?.id ?? null,
        }),
      );
      created += 1;
      console.log(`Created ${slug}`);
    }

    for (const child of node.children ?? []) {
      await insertNode(child, row, slug);
    }
  }

  try {
    for (const root of TREE) {
      await insertNode(root, null, '');
    }
  } finally {
    await dataSource.destroy();
  }

  console.log(`\nDone: ${created} created, ${skipped} already existed.`);
}

await main();
