import { Column, Entity, PrimaryColumn } from 'typeorm';

/** Key/value settings of the module (e.g. `model`). */
@Entity('dt_setting')
export class DtSettingEntity {
  @PrimaryColumn({ type: 'varchar', length: 40 }) key: string;
  @Column({ type: 'text' }) value: string;
}
