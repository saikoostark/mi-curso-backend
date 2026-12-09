import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AttributesService } from '../../identity/attributes/attributes.service.js';
import { GroupAttribute } from '../../identity/groups/group-attribute.entity.js';
import { GroupMember } from '../../identity/groups/group-member.entity.js';
import { Group } from '../../identity/groups/group.entity.js';
import { User } from '../../identity/users/user.entity.js';
import { UsersService } from '../../identity/users/users.service.js';
import { GROUP_ERRORS } from './groups.error-codes.js';

/** A group as returned by the API. */
export interface GroupView {
  id: string;
  name: string;
  description: string | null;
  attributes: string[];
  /** Number of members; filled by list and detail reads. */
  memberCount: number;
}

/** One group member as returned by the detail read. */
export interface GroupMemberView {
  id: string;
  username: string;
  email: string;
}

/** A group with its members. */
export interface GroupDetail extends GroupView {
  members: GroupMemberView[];
}

/** Optional list filters for the admin group list. */
export interface GroupListOptions {
  /** Case-insensitive partial match on name or description. */
  search?: string;
  /** Only groups that carry at least one of these attributes. */
  attributeKeys?: string[];
}

/**
 * Mutable group fields; `undefined` leaves a field untouched, `null` clears
 * the description.
 */
export interface UpdateGroupChanges {
  name?: string;
  description?: string | null;
}

/**
 * Owns the group tables: CRUD, membership and attribute attachment.
 *
 * Enforcement lives here (single source of truth, unit-testable):
 * - attachment and membership additions follow the delegation subset rule
 *   (`AttributesService.assertCanGrant`) — you can only hand out attributes
 *   you effectively hold yourself (superusers bypass);
 * - removals never escalate power and only need the route's `groups:*`
 *   attribute, checked by the capability guards (`CanManageGroupMembers`,
 *   `CanManageGroupAttributes`).
 */
@Injectable()
export class GroupsService {
  constructor(
    @InjectRepository(Group)
    private readonly groups: Repository<Group>,
    @InjectRepository(GroupAttribute)
    private readonly groupAttributes: Repository<GroupAttribute>,
    @InjectRepository(GroupMember)
    private readonly memberships: Repository<GroupMember>,
    private readonly attributes: AttributesService,
    private readonly users: UsersService,
  ) {}

  /**
   * Lists groups (name order) with their attribute keys and member counts.
   *
   * @param options - Optional text and attribute filters.
   * @returns Group views.
   */
  async list(options: GroupListOptions = {}): Promise<GroupView[]> {
    const query = this.groups
      .createQueryBuilder('group')
      .orderBy('group.name', 'ASC');

    if (options.search) {
      query.andWhere(
        `(group.name ILIKE :search ESCAPE '\\'` +
          ` OR group.description ILIKE :search ESCAPE '\\')`,
        { search: `%${options.search.replace(/[\\%_]/g, '\\$&')}%` },
      );
    }

    if (options.attributeKeys && options.attributeKeys.length > 0) {
      query.andWhere(
        'EXISTS (SELECT 1 FROM "group_attributes" ga' +
          ' WHERE ga."groupId" = group.id' +
          ' AND ga."attributeKey" IN (:...attributeKeys))',
        { attributeKeys: options.attributeKeys },
      );
    }

    const groups = await query.getMany();
    const ids = groups.map((group) => group.id);
    const [attributeMap, memberMap] = await Promise.all([
      this.attributes.attributeKeysOfGroups(ids),
      this.memberCounts(ids),
    ]);

    return groups.map((group) =>
      this.toView(
        group,
        attributeMap.get(group.id) ?? [],
        memberMap.get(group.id) ?? 0,
      ),
    );
  }

  /** Counts members per group in one query. */
  private async memberCounts(groupIds: string[]): Promise<Map<string, number>> {
    const counts = new Map<string, number>();
    if (groupIds.length === 0) {
      return counts;
    }

    const rows: { groupId: string; count: string }[] = await this.memberships
      .createQueryBuilder('member')
      .select('member.groupId', 'groupId')
      .addSelect('COUNT(*)', 'count')
      .where('member.groupId IN (:...groupIds)', { groupIds })
      .groupBy('member.groupId')
      .getRawMany();

    for (const row of rows) {
      counts.set(row.groupId, Number(row.count));
    }

    return counts;
  }

  /**
   * Loads one group or fails.
   *
   * @param id - Group id.
   * @returns The group entity.
   * @throws NotFoundException when no such group exists.
   */
  async getById(id: string): Promise<Group> {
    const group = await this.groups.findOne({ where: { id } });
    if (!group) {
      throw new NotFoundException({
        code: GROUP_ERRORS.groupNotFound,
        message: 'Group not found.',
      });
    }

    return group;
  }

  /**
   * Loads one group with its attributes and member ids.
   *
   * @param id - Group id.
   * @returns Group detail.
   * @throws NotFoundException when no such group exists.
   */
  async detail(id: string): Promise<GroupDetail> {
    const group = await this.getById(id);
    const attributes = await this.attributes.groupAttributeKeys(id);
    const rows: { id: string; username: string; email: string }[] =
      await this.memberships
        .createQueryBuilder('member')
        .innerJoin(User, 'user', 'user.id = member.userId')
        .select('user.id', 'id')
        .addSelect('user.username', 'username')
        .addSelect('user.email', 'email')
        .where('member.groupId = :id', { id })
        .orderBy('user.username', 'ASC')
        .getRawMany();

    return {
      ...this.toView(group, attributes, rows.length),
      members: rows.map((member) => ({
        id: member.id,
        username: member.username,
        email: member.email,
      })),
    };
  }

  /**
   * Creates a group.
   *
   * @param input - Name and optional description.
   * @returns The new group.
   * @throws ConflictException when the name is taken.
   */
  async create(input: {
    name: string;
    description?: string | null;
  }): Promise<GroupView> {
    if (await this.groups.existsBy({ name: input.name })) {
      throw new ConflictException({
        code: GROUP_ERRORS.groupNameTaken,
        message: 'A group with that name already exists.',
      });
    }

    const group = await this.groups.save(
      this.groups.create({
        name: input.name,
        description: input.description ?? null,
      }),
    );

    return this.toView(group, [], 0);
  }

  /**
   * Updates a group's metadata.
   *
   * @param id - Group id.
   * @param changes - Fields to change.
   * @returns The updated group.
   * @throws NotFoundException when no such group exists.
   * @throws ConflictException when the new name is taken.
   */
  async update(id: string, changes: UpdateGroupChanges): Promise<GroupView> {
    const group = await this.getById(id);

    if (changes.name !== undefined && changes.name !== group.name) {
      if (await this.groups.existsBy({ name: changes.name })) {
        throw new ConflictException({
          code: GROUP_ERRORS.groupNameTaken,
          message: 'A group with that name already exists.',
        });
      }
      group.name = changes.name;
    }

    if (changes.description !== undefined) {
      group.description = changes.description;
    }

    await this.groups.save(group);
    const [attributes, counts] = await Promise.all([
      this.attributes.groupAttributeKeys(id),
      this.memberCounts([id]),
    ]);
    return this.toView(group, attributes, counts.get(id) ?? 0);
  }

  /**
   * Deletes a group; attribute links and memberships cascade.
   *
   * @param id - Group id.
   * @throws NotFoundException when no such group exists.
   */
  async remove(id: string): Promise<void> {
    await this.getById(id);
    await this.groups.delete({ id });
  }

  /**
   * Attaches an attribute to a group (idempotent).
   *
   * @param actorId - User performing the change (subset rule applies).
   * @param groupId - Group id.
   * @param key - Attribute key to attach.
   * @returns The group's attribute keys after the change.
   * @throws NotFoundException when the group or attribute is unknown.
   * @throws ForbiddenException when the actor does not hold the key.
   */
  async attachAttribute(
    actorId: string,
    groupId: string,
    key: string,
  ): Promise<string[]> {
    await this.getById(groupId);
    await this.attributes.assertKnown(key);
    await this.attributes.assertCanGrant(actorId, [key]);

    await this.groupAttributes
      .createQueryBuilder()
      .insert()
      .values({ groupId, attributeKey: key })
      .orIgnore()
      .execute();

    return this.attributes.groupAttributeKeys(groupId);
  }

  /**
   * Detaches an attribute from a group (idempotent).
   *
   * Detaching never grants power, so only the route's
   * `groups:manage_attributes` attribute is required.
   *
   * @param groupId - Group id.
   * @param key - Attribute key to detach.
   * @returns The group's attribute keys after the change.
   * @throws NotFoundException when no such group exists.
   */
  async detachAttribute(groupId: string, key: string): Promise<string[]> {
    await this.getById(groupId);

    await this.groupAttributes.delete({ groupId, attributeKey: key });
    return this.attributes.groupAttributeKeys(groupId);
  }

  /**
   * Adds a member to a group (idempotent).
   *
   * Membership grants every attribute the group carries, so the subset rule
   * is enforced against the group's current attribute set.
   *
   * @param actorId - User performing the change (subset rule applies).
   * @param groupId - Group id.
   * @param userId - User to add.
   * @throws NotFoundException when the group or user is unknown.
   * @throws ForbiddenException when the actor does not hold the group's attributes.
   */
  async addMember(
    actorId: string,
    groupId: string,
    userId: string,
  ): Promise<void> {
    await this.getById(groupId);
    await this.users.getById(userId);

    const granted = await this.attributes.groupAttributeKeys(groupId);
    await this.attributes.assertCanGrant(actorId, granted);

    await this.memberships
      .createQueryBuilder()
      .insert()
      .values({ groupId, userId })
      .orIgnore()
      .execute();
  }

  /**
   * Removes a member from a group (idempotent).
   *
   * Removing never grants power, so only the route's
   * `groups:manage_members` attribute is required.
   *
   * @param groupId - Group id.
   * @param userId - User to remove.
   * @throws NotFoundException when no such group exists.
   */
  async removeMember(groupId: string, userId: string): Promise<void> {
    await this.getById(groupId);
    await this.memberships.delete({ groupId, userId });
  }

  /** Maps a group entity plus its attribute keys to the API shape. */
  private toView(
    group: Group,
    attributes: string[],
    memberCount: number,
  ): GroupView {
    return {
      id: group.id,
      name: group.name,
      description: group.description,
      attributes,
      memberCount,
    };
  }
}
