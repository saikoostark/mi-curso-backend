import { ApiProperty } from '@nestjs/swagger';

/**
 * One node in the public catalog tree.
 *
 * Children are ordered by name, with the id as a deterministic tie-breaker.
 * The tree intentionally omits timestamps: it is a discovery-shaped view and
 * is cached as one JSON document.
 */
export class CatalogTreeNode {
  @ApiProperty({
    format: 'uuid',
    example: '6f1a1e2a-2a5b-4f0e-9f1a-2a5b4f0e9f1a',
  })
  id: string;

  @ApiProperty({ example: 'Backend development' })
  name: string;

  @ApiProperty({ example: 'backend-development' })
  slug: string;

  @ApiProperty({
    type: String,
    nullable: true,
    example: 'APIs, databases and server-side architecture.',
  })
  description: string | null;

  @ApiProperty({
    format: 'uuid',
    nullable: true,
    example: null,
  })
  parentId: string | null;

  @ApiProperty({
    type: () => [CatalogTreeNode],
    description: 'Direct children, recursively ordered by name.',
  })
  children: CatalogTreeNode[];
}

/**
 * Flat catalog representation used by the administrative management surface.
 */
export class CatalogView {
  @ApiProperty({
    format: 'uuid',
    example: '6f1a1e2a-2a5b-4f0e-9f1a-2a5b4f0e9f1a',
  })
  id: string;

  @ApiProperty({ example: 'Backend development' })
  name: string;

  @ApiProperty({ example: 'backend-development' })
  slug: string;

  @ApiProperty({
    type: String,
    nullable: true,
    example: 'APIs, databases and server-side architecture.',
  })
  description: string | null;

  @ApiProperty({
    format: 'uuid',
    nullable: true,
    example: null,
  })
  parentId: string | null;

  @ApiProperty({ format: 'date-time', example: '2026-01-01T00:00:00.000Z' })
  createdAt: string;

  @ApiProperty({ format: 'date-time', example: '2026-01-01T00:00:00.000Z' })
  updatedAt: string;
}
