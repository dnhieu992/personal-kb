import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, In, Repository } from 'typeorm';
import { newId } from '../../../platform/database/ids';
import { normalizeTags } from '../domain/tags';
import { TagEntity } from '../infra/tag.entity';

/**
 * One shared tag vocabulary for notes (`note_tag`) and tasks (`task_tag`). Owners keep their
 * own link table; this service only creates tag rows and drops the ones nothing points at.
 */
@Injectable()
export class TagService {
  constructor(@InjectRepository(TagEntity) private readonly tags: Repository<TagEntity>) {}

  /** Normalizes the names, creates the missing tags, returns them (in normalized order). */
  async upsert(m: EntityManager, raw: string[]): Promise<TagEntity[]> {
    const names = normalizeTags(raw);
    if (!names.length) return [];
    await m
      .createQueryBuilder()
      .insert()
      .into(TagEntity)
      .values(names.map((name) => ({ id: newId(), name })))
      .orIgnore()
      .execute();
    const rows = await m.find(TagEntity, { where: { name: In(names) } });
    const byName = new Map(rows.map((r) => [r.name, r]));
    return names.map((n) => byName.get(n)).filter((t): t is TagEntity => !!t);
  }

  /** Deletes tags that no note and no task uses any more. */
  async prune(m: EntityManager): Promise<void> {
    await m.query(
      `DELETE FROM tag WHERE NOT EXISTS (SELECT 1 FROM note_tag nt WHERE nt.tag_id = tag.id)
       AND NOT EXISTS (SELECT 1 FROM task_tag tt WHERE tt.tag_id = tag.id)`,
    );
  }

  /** Every tag name, for autocomplete. */
  async names(): Promise<string[]> {
    const rows = await this.tags.find({ select: ['name'], order: { name: 'ASC' } });
    return rows.map((r) => r.name);
  }
}
