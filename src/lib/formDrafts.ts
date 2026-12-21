type StoredControl =
  | { kind: 'value'; value: string }
  | { kind: 'values'; value: string[] }
  | { kind: 'checked'; value: boolean };

interface StoredFormDraft {
  fields: Record<string, StoredControl>;
  hasSelectedFiles: boolean;
}

type DraftControl = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;

const CLEAR_DRAFT_EVENT = 'hopelmar:clear-form-draft';
let lastSubmittedForm: HTMLFormElement | null = null;
let lastSubmittedAt = 0;

const isDraftControl = (element: Element): element is DraftControl => (
  element instanceof HTMLInputElement
  || element instanceof HTMLTextAreaElement
  || element instanceof HTMLSelectElement
);

const isExcludedControl = (element: DraftControl) => {
  if (element instanceof HTMLInputElement) {
    if (['button', 'submit', 'reset', 'hidden', 'password', 'file'].includes(element.type)) return true;
  }
  const autocomplete = element.autocomplete.toLowerCase();
  return autocomplete.includes('password')
    || autocomplete === 'one-time-code'
    || /password|passcode|otp/i.test(element.name);
};

const getPlaceholder = (element: DraftControl) => (
  element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement
    ? element.placeholder
    : ''
);

const getControlKey = (element: DraftControl, index: number, occurrences: Map<string, number>) => {
  const label = element.closest('label')?.textContent?.replace(/\s+/g, ' ').trim() || '';
  const baseKey = element.dataset.draftField
    || element.name
    || element.id
    || `${element.type || element.tagName.toLowerCase()}:${getPlaceholder(element) || label || index}`;
  const occurrence = occurrences.get(baseKey) || 0;
  occurrences.set(baseKey, occurrence + 1);
  return occurrence ? `${baseKey}#${occurrence}` : baseKey;
};

const hash = (value: string) => {
  let result = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    result ^= value.charCodeAt(index);
    result = Math.imul(result, 16777619);
  }
  return (result >>> 0).toString(36);
};

const getFormKey = (form: HTMLFormElement, index: number) => {
  if (form.dataset.draftKey) return form.dataset.draftKey;
  if (form.id) return form.id;
  const signature = Array.from(form.elements)
    .filter(isDraftControl)
    .map((element) => element.name || element.id || getPlaceholder(element) || element.type)
    .join('|');
  return `form-${index}-${hash(signature)}`;
};

const getDraftStorageKey = (userId: string, scope: string, formKey: string) => (
  `hopelmar.form-draft.v1.${encodeURIComponent(userId)}.${encodeURIComponent(scope)}.${encodeURIComponent(formKey)}`
);

const getFormControls = (form: HTMLFormElement) => (
  Array.from(form.elements).filter(isDraftControl)
);

const serializeForm = (form: HTMLFormElement): StoredFormDraft => {
  const fields: Record<string, StoredControl> = {};
  const occurrences = new Map<string, number>();
  let hasSelectedFiles = false;

  getFormControls(form).forEach((element, index) => {
    if (element instanceof HTMLInputElement && element.type === 'file') {
      hasSelectedFiles = hasSelectedFiles || Boolean(element.files?.length);
      return;
    }
    if (isExcludedControl(element)) return;

    const key = getControlKey(element, index, occurrences);
    if (element instanceof HTMLInputElement && ['checkbox', 'radio'].includes(element.type)) {
      fields[key] = { kind: 'checked', value: element.checked };
    } else if (element instanceof HTMLSelectElement && element.multiple) {
      fields[key] = {
        kind: 'values',
        value: Array.from(element.selectedOptions, (option) => option.value),
      };
    } else {
      fields[key] = { kind: 'value', value: element.value };
    }
  });

  return { fields, hasSelectedFiles };
};

const restoreForm = (
  form: HTMLFormElement,
  storageKey: string,
  onNotice: (message: string) => void,
) => {
  form.dataset.formDraftStorageKey = storageKey;
  if (form.dataset.formDraftRestored === storageKey) return;
  form.dataset.formDraftRestored = storageKey;

  let draft: StoredFormDraft | null = null;
  try {
    const rawDraft = localStorage.getItem(storageKey);
    if (!rawDraft) return;
    const parsedDraft = JSON.parse(rawDraft) as StoredFormDraft;
    if (!parsedDraft.fields || typeof parsedDraft.fields !== 'object') {
      throw new Error('Stored form draft has an invalid format.');
    }
    draft = parsedDraft;
  } catch (error) {
    console.error('Failed to restore form draft.', error);
    try {
      localStorage.removeItem(storageKey);
    } catch (removeError) {
      console.error('Failed to remove invalid form draft.', removeError);
    }
    return;
  }

  const occurrences = new Map<string, number>();
  const controls = getFormControls(form);
  form.dataset.restoringFormDraft = 'true';
  controls.forEach((element, index) => {
    if (isExcludedControl(element)) return;
    const key = getControlKey(element, index, occurrences);
    const savedControl = draft?.fields[key];
    if (!savedControl) return;

    if (savedControl.kind === 'checked' && element instanceof HTMLInputElement) {
      if (element.type === 'checkbox' && element.checked !== savedControl.value) {
        element.click();
      } else if (element.type === 'radio' && savedControl.value && !element.checked) {
        element.click();
      }
      return;
    }
    if (savedControl.kind === 'values' && element instanceof HTMLSelectElement && element.multiple) {
      const selectedValues = new Set(savedControl.value);
      Array.from(element.options).forEach((option) => {
        option.selected = selectedValues.has(option.value);
      });
      element.dispatchEvent(new Event('change', { bubbles: true }));
      return;
    }
    if (savedControl.kind !== 'value') return;

    const prototype = Object.getPrototypeOf(element);
    const setter = Object.getOwnPropertyDescriptor(prototype, 'value')?.set;
    setter?.call(element, savedControl.value);
    element.dispatchEvent(new Event(
      element instanceof HTMLSelectElement ? 'change' : 'input',
      { bubbles: true },
    ));
  });
  window.setTimeout(() => {
    delete form.dataset.restoringFormDraft;
  }, 0);

  const hasRestoredValues = Object.keys(draft.fields).length > 0;
  const needsFileReselection = draft.hasSelectedFiles && controls.some(
    (element) => element instanceof HTMLInputElement && element.type === 'file',
  );
  if (hasRestoredValues || needsFileReselection) {
    onNotice(needsFileReselection
      ? 'Draft formulir dipulihkan. File upload perlu dipilih ulang.'
      : 'Draft formulir sebelumnya dipulihkan.');
  }
};

export const clearFormDraft = (form: HTMLFormElement | null) => {
  if (!form?.dataset.formDraftStorageKey) return;
  form.dispatchEvent(new CustomEvent(CLEAR_DRAFT_EVENT, { bubbles: true }));
};

export const clearStoredFormDraft = (userId: string, scope: string, formKey: string) => {
  try {
    localStorage.removeItem(getDraftStorageKey(userId, scope, formKey));
  } catch (error) {
    console.error('Failed to clear form draft.', error);
  }
};

export const clearLastSubmittedFormDraft = () => {
  if (Date.now() - lastSubmittedAt > 300_000) {
    lastSubmittedForm = null;
    return;
  }
  if (!lastSubmittedForm) return;
  clearFormDraft(lastSubmittedForm);
  lastSubmittedForm = null;
  lastSubmittedAt = 0;
};

export const installFormDraftPersistence = (
  root: HTMLElement,
  userId: string,
  scope: string,
  onNotice: (message: string) => void,
) => {
  const getForms = () => [
    ...(root instanceof HTMLFormElement ? [root] : []),
    ...Array.from(root.querySelectorAll('form')),
  ];

  let scanScheduled = false;
  const pendingWrites = new Map<HTMLFormElement, number>();

  const scanForms = () => {
    scanScheduled = false;
    getForms().forEach((form, index) => {
      if (form.dataset.formDraftManaged === 'state') return;
      const formKey = getFormKey(form, index);
      restoreForm(form, getDraftStorageKey(userId, scope, formKey), onNotice);
    });
  };

  const scheduleScanForms = () => {
    if (scanScheduled) return;
    scanScheduled = true;
    window.requestAnimationFrame(scanForms);
  };

  const writeDraft = (form: HTMLFormElement) => {
    const storageKey = form.dataset.formDraftStorageKey;
    if (!storageKey) return;
    const draft = serializeForm(form);
    try {
      localStorage.setItem(storageKey, JSON.stringify(draft));
    } catch (error) {
      console.error('Failed to save form draft.', error);
      onNotice('Draft tidak dapat disimpan di browser. Pastikan ruang penyimpanan tersedia.');
    }
  };

  const scheduleWriteDraft = (form: HTMLFormElement, immediate = false) => {
    const existingTimer = pendingWrites.get(form);
    if (existingTimer !== undefined) {
      window.clearTimeout(existingTimer);
      pendingWrites.delete(form);
    }
    if (immediate) {
      writeDraft(form);
      return;
    }
    const timer = window.setTimeout(() => {
      pendingWrites.delete(form);
      writeDraft(form);
    }, 250);
    pendingWrites.set(form, timer);
  };

  const handleInput = (event: Event) => {
    if (!(event.target instanceof Element)) return;
    const form = event.target.closest('form');
    if (
      !(form instanceof HTMLFormElement)
      || form.dataset.restoringFormDraft
      || form.dataset.formDraftManaged === 'state'
    ) return;
    scheduleWriteDraft(form, event.type === 'change');
  };

  const handleSubmit = (event: Event) => {
    if (
      !(event.target instanceof HTMLFormElement)
      || event.target.dataset.formDraftManaged === 'state'
    ) return;
    const existingTimer = pendingWrites.get(event.target);
    if (existingTimer !== undefined) {
      window.clearTimeout(existingTimer);
      pendingWrites.delete(event.target);
    }
    lastSubmittedForm = event.target;
    lastSubmittedAt = Date.now();
  };

  const handleClear = (event: Event) => {
    if (!(event.target instanceof HTMLFormElement)) return;
    const form = event.target;
    const existingTimer = pendingWrites.get(form);
    if (existingTimer !== undefined) {
      window.clearTimeout(existingTimer);
      pendingWrites.delete(form);
    }
    const storageKey = form.dataset.formDraftStorageKey;
    if (!storageKey) return;
    try {
      localStorage.removeItem(storageKey);
    } catch (error) {
      console.error('Failed to clear form draft.', error);
    }
  };

  root.addEventListener('input', handleInput);
  root.addEventListener('change', handleInput);
  root.addEventListener('submit', handleSubmit, true);
  root.addEventListener(CLEAR_DRAFT_EVENT, handleClear);

  const hasFormNodes = (nodes: NodeList) => {
    for (let i = 0; i < nodes.length; i += 1) {
      const node = nodes[i];
      if (!(node instanceof Element)) continue;
      if (node.tagName === 'FORM' || node.querySelector('form')) return true;
    }
    return false;
  };

  const observer = new MutationObserver((mutations) => {
    for (let i = 0; i < mutations.length; i += 1) {
      if (mutations[i].addedNodes.length > 0 && hasFormNodes(mutations[i].addedNodes)) {
        scheduleScanForms();
        break;
      }
    }
  });
  observer.observe(root, { childList: true, subtree: true });
  scanForms();

  return () => {
    observer.disconnect();
    pendingWrites.forEach((timer, form) => {
      window.clearTimeout(timer);
      if (root.contains(form)) writeDraft(form);
    });
    pendingWrites.clear();
    root.removeEventListener('input', handleInput);
    root.removeEventListener('change', handleInput);
    root.removeEventListener('submit', handleSubmit, true);
    root.removeEventListener(CLEAR_DRAFT_EVENT, handleClear);
    if (lastSubmittedForm && !root.contains(lastSubmittedForm)) {
      lastSubmittedForm = null;
    }
  };
};
