import React from 'react'
import { useForm } from '../../../src'
import type { Atom } from '../../../src'

export function ValuesAtomForm({
  valuesAtom,
  onRender,
}: {
  valuesAtom: Atom<{ name: string; email: string }>
  onRender?: () => void
}) {
  onRender?.()
  const form = useForm({
    defaultValues: { name: '', email: '' },
    valuesAtom,
    onSubmit: ({ value }) => valuesAtom.set(value),
  })

  return (
    <>
      <form.Field name="name">
        {(field) => (
          <label>
            Name
            <input
              value={field.value}
              onChange={(event) => field.handleChange(event.target.value)}
            />
          </label>
        )}
      </form.Field>
      <form.Field name="email">
        {(field) => (
          <label>
            Email
            <input
              value={field.value}
              onChange={(event) => field.handleChange(event.target.value)}
            />
          </label>
        )}
      </form.Field>
      <form.Subscribe selector={(state) => state.isDirty}>
        {(isDirty) => (
          <output aria-label="Form dirty">{String(isDirty)}</output>
        )}
      </form.Subscribe>
      <button onClick={() => form.handleSubmit()}>Submit</button>
    </>
  )
}
