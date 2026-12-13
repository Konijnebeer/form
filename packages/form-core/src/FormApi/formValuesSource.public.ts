import type { FormApi } from './FormApi.public'
import type { ScopedErrorTypes } from '../validation/state.public'

/**
 * How the form's draft follows its `valuesAtom` when the atom changes.
 *
 * - `'keepEdited'` keeps edited top-level fields and updates the others.
 * - `'reset'` resets the form to the atom's values.
 */
export type ReconcileValuesBehaviour = 'keepEdited' | 'reset'

/**
 * @typeParam TFormData - Library-managed. Do not specify explicitly.
 */
export interface ReconcileValuesContext<in out TFormData> {
  /** The atom's new values. */
  values: TFormData
  /** The atom's values before the change. */
  previousValues: TFormData
  formApi: FormApi<TFormData, ScopedErrorTypes, any>
}

/**
 * Chooses how the draft follows one change of `valuesAtom`. Return
 * `'ignore'` to leave the draft as it is.
 *
 * @typeParam TFormData - Library-managed. Do not specify explicitly.
 */
export type ReconcileValuesFn<in out TFormData> = (
  context: ReconcileValuesContext<TFormData>,
) => ReconcileValuesBehaviour | 'ignore'
