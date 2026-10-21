import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import type { Relation } from 'typeorm';

/**
 * A node in the public course catalog tree.
 *
 * Catalogs nest through `parentId`; a course may be attached to any number of
 * nodes, so a broad parent and a specific child can both describe it. The
 * global unique slug is the public identifier. Deletion is deliberately
 * restricted while children or course links exist — the service answers a
 * domain conflict instead of silently detaching content.
 */
@Entity('catalogs')
@Index('uq_catalogs_slug', ['slug'], { unique: true })
@Index('idx_catalogs_parent_id', ['parentId'])
export class Catalog {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 100 })
  name: string;

  @Column({ type: 'varchar', length: 120 })
  slug: string;

  @Column({ type: 'text', nullable: true })
  description: string | null;

  @ManyToOne(() => Catalog, { nullable: true, onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'parentId',
    foreignKeyConstraintName: 'FK_catalogs_parent',
  })
  parent: Relation<Catalog | null>;

  @Column({ type: 'uuid', nullable: true })
  parentId: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
