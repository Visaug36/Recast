import {
  PDFButton,
  PDFCheckBox,
  PDFDropdown,
  type PDFDocument,
  type PDFField,
  PDFOptionList,
  PDFRadioGroup,
  PDFSignature,
  PDFTextField,
} from 'pdf-lib';
import type { Warning } from '@/lib/registry/types';
import { changed, fail, lost, note } from '@/lib/registry/shared';
import type { FieldKind, FormField } from './types';

function kindOf(field: PDFField): FieldKind {
  if (field instanceof PDFTextField) return 'text';
  if (field instanceof PDFCheckBox) return 'checkbox';
  if (field instanceof PDFRadioGroup) return 'radio';
  if (field instanceof PDFDropdown) return 'dropdown';
  if (field instanceof PDFOptionList) return 'list';
  if (field instanceof PDFSignature) return 'signature';
  if (field instanceof PDFButton) return 'button';
  return 'button';
}

/** The fields of a PDF form, with what is in them now. */
export function listFields(doc: PDFDocument): FormField[] {
  let fields: PDFField[];
  try {
    fields = doc.getForm().getFields();
  } catch {
    return [];
  }
  return fields.map((field) => {
    const kind = kindOf(field);
    const base = { name: field.getName(), kind, readOnly: field.isReadOnly() };
    if (field instanceof PDFTextField) {
      return { ...base, value: field.getText() ?? '', multiline: field.isMultiline() };
    }
    if (field instanceof PDFCheckBox) return { ...base, value: field.isChecked() };
    if (field instanceof PDFRadioGroup) {
      return { ...base, value: field.getSelected() ?? '', options: field.getOptions() };
    }
    if (field instanceof PDFDropdown || field instanceof PDFOptionList) {
      return {
        ...base,
        value: field.getSelected()[0] ?? '',
        options: field.getOptions(),
      };
    }
    return { ...base, value: '' };
  });
}

export function hasXfa(doc: PDFDocument): boolean {
  try {
    return doc.getForm().hasXFA();
  } catch {
    return false;
  }
}

/**
 * Fills a form, and flattens it when asked: the answers become part of the
 * page and the fields go, so nobody can change them later.
 */
export function fillForm(
  doc: PDFDocument,
  values: Record<string, string | boolean>,
  flatten: boolean,
): Warning[] {
  const form = doc.getForm();
  const fields = form.getFields();
  if (fields.length === 0) fail('This PDF has no form fields to fill.');
  const warnings: Warning[] = [];

  if (form.hasXFA()) {
    form.deleteXFA();
    warnings.push(
      changed(
        'This form also had a dynamic (XFA) version, which some readers show instead. Recast removed it so every reader shows the answers you typed.',
      ),
    );
  }

  const skipped: string[] = [];
  for (const field of fields) {
    const name = field.getName();
    if (!(name in values)) continue;
    const value = values[name];
    if (field.isReadOnly()) {
      skipped.push(name);
      continue;
    }
    try {
      if (field instanceof PDFTextField) {
        const text = String(value ?? '');
        const max = field.getMaxLength();
        field.setText(max !== undefined && text.length > max ? text.slice(0, max) : text);
      } else if (field instanceof PDFCheckBox) {
        if (value === true) field.check();
        else field.uncheck();
      } else if (field instanceof PDFRadioGroup) {
        if (value) field.select(String(value));
        else field.clear();
      } else if (field instanceof PDFDropdown || field instanceof PDFOptionList) {
        if (value) field.select(String(value));
        else field.clear();
      }
    } catch (cause) {
      fail(`Recast could not put that answer in the field "${name}".`, cause);
    }
  }
  if (skipped.length > 0) {
    warnings.push(
      lost(
        `${skipped.length === 1 ? 'One field is' : `${skipped.length} fields are`} locked by the form, so ${skipped.length === 1 ? 'its answer was' : 'their answers were'} not changed: ${skipped.join(', ')}.`,
      ),
    );
  }

  try {
    form.updateFieldAppearances();
  } catch (cause) {
    fail(
      'An answer uses letters the form’s font cannot draw. For now Recast fills forms with Western European letters, numbers and punctuation only.',
      cause,
    );
  }

  if (flatten) {
    form.flatten();
    warnings.push(
      note('The answers are now part of the page, so the form can no longer be edited.'),
    );
  }
  return warnings;
}
