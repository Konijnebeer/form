import { describe, expectTypeOf, it } from 'vitest'
import { createAtom, createStore } from '@tanstack/store'
import { formOptions } from '../../src/FormApi/formOptions.public'

describe('valuesAtom', () => {
  it('accepts writable atoms, derived atoms, and stores of the form values', () => {
    const defaultValues = { name: '' }
    const valuesAtom = createAtom(defaultValues)

    formOptions({ defaultValues, valuesAtom })
    formOptions({
      defaultValues,
      valuesAtom: createAtom(() => valuesAtom.get()),
    })
    formOptions({ defaultValues, valuesAtom: createStore(defaultValues) })
  })

  it('infers form values from defaultValues instead of the atom', () => {
    formOptions({
      defaultValues: { name: '' },
      // @ts-expect-error the atom holds a different value type
      valuesAtom: createAtom({ name: 1 }),
    })
  })
})

describe('reconcileValues', () => {
  it('infers the callback context from the form values', () => {
    formOptions({
      defaultValues: { name: '' },
      reconcileValues: ({ values, previousValues, formApi }) => {
        expectTypeOf(values).toEqualTypeOf<{ name: string }>()
        expectTypeOf(previousValues).toEqualTypeOf<{ name: string }>()
        expectTypeOf(formApi.state.values).toEqualTypeOf<{ name: string }>()

        return formApi.state.isDirty ? 'ignore' : 'reset'
      },
    })
  })
})
