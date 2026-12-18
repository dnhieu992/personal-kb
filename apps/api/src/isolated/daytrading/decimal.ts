import { ValueTransformer } from 'typeorm';

/** MySQL DECIMAL comes back as a string; the module works in numbers. */
export const decimal: ValueTransformer = {
  to: (v: number | null | undefined) => v,
  from: (v: string | null) => (v == null ? null : Number(v)),
};
