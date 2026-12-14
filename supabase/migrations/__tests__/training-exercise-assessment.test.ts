import { readFileSync } from 'fs';

const sql = readFileSync('supabase/migrations/20261229120000_training_exercise_assessment.sql', 'utf8');
const baseline = readFileSync('supabase/migrations/20261119120000_training_document_v1_baseline.sql', 'utf8');

const fn = (text: string) => {
  const start = text.indexOf('CREATE OR REPLACE FUNCTION public.training_document_v1(');
  return text.slice(start, text.indexOf('end$function$;', start));
};

describe('training exercise assessment migration', () => {
  it('only adds a nullable column with a fixed set of values', () => {
    expect(sql).toMatch(/add column if not exists assessment text;/);
    expect(sql).toContain("array['sehr_gut', 'gut', 'durchzogen', 'schwierig']");
    expect(sql).not.toMatch(/\bdelete from public\.training_exercises\b(?![^\n]*not\(id=any\(ids\)\))/);
    expect(sql).not.toMatch(/drop (table|column)/i);
    expect(sql).not.toMatch(/update public\.training_exercises set assessment/);
    expect(sql).not.toMatch(/assessment[^\n]*default/i);
  });

  it('keeps training_document_v1 identical except for the assessment field', () => {
    const expected = fn(baseline)
      .replace("'rating_scale','notes'", "'rating_scale','assessment','notes'")
      .replace('rating_scale=ex.rating_scale,notes=ex.notes', 'rating_scale=ex.rating_scale,assessment=ex.assessment,notes=ex.notes');
    expect(fn(sql)).toBe(expected);
    expect(sql).toContain('grant execute on function public.training_document_v1(text, jsonb) to authenticated;');
  });
});
