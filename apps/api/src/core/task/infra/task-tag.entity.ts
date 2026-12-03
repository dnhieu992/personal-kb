import { Entity, PrimaryColumn } from 'typeorm';

@Entity('task_tag')
export class TaskTagEntity {
  @PrimaryColumn({ name: 'task_id', type: 'char', length: 36 }) taskId: string;
  @PrimaryColumn({ name: 'tag_id', type: 'char', length: 36 }) tagId: string;
}
