import { batch, compareDeep } from '@tanstack/store'
import type { Readable, Subscription } from '@tanstack/store'
import type { InternalFormApi } from './FormApi.lib'

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null) return false
  const prototype: unknown = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

/**
 * Compares a draft with the source's new values per top-level field. A field
 * is edited when it differs from `synced`. Values that are not plain objects
 * count as one field.
 */
export function diffEditedValues(
  draft: unknown,
  synced: unknown,
  next: unknown,
): {
  /** Unedited fields that differ from the source. */
  followed: Array<[name: string, value: unknown]>
  /** Whether an edited field still differs from the source. */
  hasKeptEdits: boolean
} {
  if (!isPlainObject(draft) || !isPlainObject(synced) || !isPlainObject(next)) {
    return {
      followed: [],
      hasKeptEdits: !compareDeep(draft, synced) && !compareDeep(draft, next),
    }
  }

  const followed: Array<[string, unknown]> = []
  let hasKeptEdits = false

  for (const name of new Set([...Object.keys(draft), ...Object.keys(next)])) {
    if (compareDeep(draft[name], next[name])) continue

    if (compareDeep(draft[name], synced[name])) {
      followed.push([name, next[name]])
    } else {
      hasKeptEdits = true
    }
  }

  return { followed, hasKeptEdits }
}

/**
 * Settles a source change made while the form submitted, per top-level field.
 * Fields the source did not change keep their synced value. Changed fields that
 * were not edited follow the source. Changed fields that were edited count as
 * committed: `submitted` becomes their synced value, because `onSubmit` may
 * store them in another shape. Values that are not plain objects count as one
 * field.
 */
function settleSubmittedValues(
  draft: unknown,
  base: { source: unknown; synced: unknown },
  next: unknown,
  submitted: unknown,
): {
  /** Unedited fields that differ from the source. */
  followed: Array<[name: string, value: unknown]>
  /** The draft that counts as matching the source afterwards. */
  synced: unknown
} {
  if (
    !isPlainObject(draft) ||
    !isPlainObject(base.source) ||
    !isPlainObject(base.synced) ||
    !isPlainObject(next) ||
    !isPlainObject(submitted)
  ) {
    if (compareDeep(next, base.source)) {
      return { followed: [], synced: base.synced }
    }
    return compareDeep(draft, base.synced)
      ? { followed: [], synced: next }
      : { followed: [], synced: submitted }
  }

  const followed: Array<[string, unknown]> = []
  const synced: Record<string, unknown> = { ...base.synced }
  const names = new Set([
    ...Object.keys(draft),
    ...Object.keys(base.source),
    ...Object.keys(next),
  ])

  for (const name of names) {
    if (compareDeep(next[name], base.source[name])) continue

    if (compareDeep(draft[name], base.synced[name])) {
      synced[name] = next[name]
      if (!compareDeep(draft[name], next[name])) {
        followed.push([name, next[name]])
      }
    } else {
      synced[name] = submitted[name]
    }
  }

  return { followed, synced }
}

interface SubmitWindow<TFormData> {
  /** The source's and synced values when the first attempt started. */
  base: { source: TFormData; synced: TFormData }
  /** The values of the last successful attempt. */
  submitted: TFormData | undefined
  isSuccessful: boolean
}

/** Keeps the form's draft in step with its `valuesAtom`. */
export class FormValuesSync<TFormData> {
  private readonly form: InternalFormApi<TFormData>
  private source: Readable<TFormData> | undefined
  private subscription: Subscription | null = null
  private isMounted = false
  /** The source's values when the draft was last reconciled. */
  private sourceValues: TFormData | undefined
  /**
   * The draft that counts as matching the source. Top-level fields that differ
   * from it are edited.
   */
  private syncedValues: TFormData | undefined
  /** Attempts that started and have not settled. */
  private readonly attempts = new Set<object>()
  /**
   * Open while attempts run. Source changes wait until it closes, so they
   * cannot cancel submit validation or overwrite values being submitted.
   */
  private submitWindow: SubmitWindow<TFormData> | null = null
  /** A window that closed while unmounted, settled on the next mount. */
  private pendingSettle: SubmitWindow<TFormData> | null = null

  constructor(
    form: InternalFormApi<TFormData>,
    source: Readable<TFormData> | undefined,
  ) {
    this.form = form
    this.source = source
    if (source) this.sourceValues = this.syncedValues = source.get()
  }

  mount(): () => void {
    this.isMounted = true
    this.subscribe()

    return () => {
      this.isMounted = false
      this.unsubscribe()
    }
  }

  setSource(source: Readable<TFormData> | undefined): void {
    if (source === this.source) return

    this.unsubscribe()
    // A draft that followed no atom has no edits to keep.
    if (!this.source) {
      this.sourceValues = this.syncedValues = this.form._atoms.values.get()
    }
    this.source = source

    if (this.isMounted) this.subscribe()
  }

  beginAttempt(submission: object): void {
    if (!this.source) return

    this.submitWindow ??= {
      base: {
        source: this.sourceValues as TFormData,
        synced: this.syncedValues as TFormData,
      },
      submitted: undefined,
      isSuccessful: false,
    }
    this.attempts.add(submission)
  }

  endAttempt(
    submission: object,
    submitted: TFormData,
    successful: boolean,
  ): void {
    if (!this.attempts.delete(submission)) return

    const submitWindow = this.submitWindow
    if (!submitWindow) return
    if (successful) {
      submitWindow.submitted = submitted
      submitWindow.isSuccessful = true
    }
    if (this.attempts.size > 0) return

    this.submitWindow = null
    if (this.isMounted) {
      this.settle(submitWindow)
    } else {
      this.pendingSettle = submitWindow
    }
  }

  private subscribe(): void {
    if (!this.source || this.subscription) return

    this.subscription = this.source.subscribe(() => this.handleSourceChange())

    // The source may have changed while nothing was subscribed.
    const pendingSettle = this.pendingSettle
    this.pendingSettle = null
    if (pendingSettle) {
      this.settle(pendingSettle)
    } else {
      this.handleSourceChange()
    }
  }

  private unsubscribe(): void {
    this.subscription?.unsubscribe()
    this.subscription = null
  }

  /** Settles source changes made while attempts ran. */
  private settle(submitWindow: SubmitWindow<TFormData>): void {
    const source = this.source
    if (!source) return

    // Without a successful attempt, a change of the source came from outside.
    if (!submitWindow.isSuccessful) {
      this.handleSourceChange({ keepSubmissionState: true })
      return
    }

    const form = this.form
    const next = source.get()
    const previousValues = submitWindow.base.source
    this.sourceValues = next
    if (compareDeep(next, previousValues)) return

    // The form's own commit never rewrites edited fields: they may hold newer
    // input, and the source may store the values in another shape.
    const draft = form._atoms.values.get()
    const { followed, synced } = settleSubmittedValues(
      draft,
      submitWindow.base,
      next,
      submitWindow.submitted,
    )

    if (followed.length > 0) {
      if (this.resolveBehaviour(next, previousValues) === 'ignore') {
        // Fields are only followed for plain objects.
        const baseSynced = submitWindow.base.synced as Record<string, unknown>
        for (const [name] of followed) {
          ;(synced as Record<string, unknown>)[name] = baseSynced[name]
        }
      } else {
        batch(() => {
          for (const [name, value] of followed) {
            form._resetFieldTo(name, value)
          }
        })
      }
    }
    this.syncedValues = synced as TFormData

    if (
      form._atoms.meta.isDirty.get() &&
      compareDeep(form._atoms.values.get(), next)
    ) {
      this.syncedValues = next
      form._reset(next, {
        updateDefaultValues: false,
        keepSubmissionState: true,
      })
    }
  }

  private resolveBehaviour(next: TFormData, previousValues: TFormData) {
    const form = this.form
    const reconcileValues = form._options.reconcileValues ?? 'keepEdited'
    return typeof reconcileValues === 'function'
      ? reconcileValues({ values: next, previousValues, formApi: form })
      : reconcileValues
  }

  /**
   * Reconciles the draft with a change of the source. With
   * `keepSubmissionState`, only the fields that change are reset, so the
   * outcome of a submission that just failed stays visible.
   */
  private handleSourceChange(opts?: { keepSubmissionState?: boolean }): void {
    if (!this.source || !this.isMounted || this.submitWindow) return

    const next = this.source.get()
    const previousValues = this.sourceValues as TFormData
    // Equal values may arrive in a new object, for example from a derived atom.
    if (compareDeep(next, previousValues)) {
      this.sourceValues = next
      return
    }

    const form = this.form
    this.sourceValues = next

    const behaviour = this.resolveBehaviour(next, previousValues)
    if (behaviour === 'ignore') return

    const draft = form._atoms.values.get()
    const syncedValues = this.syncedValues
    this.syncedValues = next

    // 'reset' treats every field as unedited.
    const { followed, hasKeptEdits } = diffEditedValues(
      draft,
      behaviour === 'reset' ? draft : syncedValues,
      next,
    )

    if (hasKeptEdits || (opts?.keepSubmissionState && followed.length > 0)) {
      batch(() => {
        for (const [name, value] of followed) {
          form._resetFieldTo(name, value)
        }
      })
      return
    }

    if (compareDeep(draft, next)) {
      // Only a draft whose edits now match needs to become pristine.
      if (form._atoms.meta.isDirty.get() && !opts?.keepSubmissionState) {
        form._reset(next, {
          updateDefaultValues: false,
          keepSubmissionState: true,
        })
      }
      return
    }

    form._reset(next, {
      updateDefaultValues: false,
      keepSubmissionState: opts?.keepSubmissionState,
    })
  }
}
