import { ValueTransformer } from 'typeorm';

/** pg returns NUMERIC as a string; money columns are read back as numbers. */
export const numeric: ValueTransformer = {
  to: (v: number | null | undefined) => v,
  from: (v: string | number | null) => (v === null || v === undefined ? null : Number(v)),
};
