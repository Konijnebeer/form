import { describe, expect, it, vi } from 'vitest'
import { createAtom } from '@tanstack/store'
import { InternalFormApi } from '../../src/FormApi/FormApi.lib'
import { diffEditedValues } from '../../src/FormApi/formValuesSource.lib'
import { promiseWithResolvers } from '../test-utils'

describe('diffEditedValues', () => {
  it('follows unedited fields and keeps edits that differ from the source', () => {
    expect(
      diffEditedValues(
        { name: 'edited', email: 'same@example.com', tags: ['a'] },
        { name: '', email: '', tags: ['a'] },
        { name: 'source', email: 'same@example.com', tags: ['b'] },
      ),
    ).toEqual({ followed: [['tags', ['b']]], hasKeptEdits: true })
  })

  it('follows fields the source adds or removes', () => {
    expect(
      diffEditedValues({ name: '' }, { name: '' }, { email: 'a@example.com' }),
    ).toEqual({
      followed: [
        ['name', undefined],
        ['email', 'a@example.com'],
      ],
      hasKeptEdits: false,
    })
  })

  it('compares values that are not plain objects as one field', () => {
    expect(diffEditedValues(['a'], ['a'], ['b'])).toEqual({
      followed: [],
      hasKeptEdits: false,
    })
    expect(diffEditedValues(['edited'], ['a'], ['b'])).toEqual({
      followed: [],
      hasKeptEdits: true,
    })
  })
})

describe('InternalFormApi - valuesAtom', () => {
  it('starts from the atom values and keeps defaultValues for reset', () => {
    const valuesAtom = createAtom({ name: 'Ada' })
    const form = new InternalFormApi({
      defaultValues: { name: '' },
      valuesAtom,
    })

    expect(form.state.values).toEqual({ name: 'Ada' })
    expect(form.defaultValues).toEqual({ name: '' })
    expect(form.state.isDefaultValue).toBe(false)
    expect(form.state.isDirty).toBe(false)

    form.reset()

    expect(form.state.values).toEqual({ name: '' })
  })

  it('prefers server state values over the atom values', () => {
    const form = new InternalFormApi({
      defaultValues: { name: '' },
      valuesAtom: createAtom({ name: 'Ada' }),
      serverState: {
        values: { name: 'Server' },
        submissionAttempts: 1,
        validationResults: [],
      },
    })

    expect(form.state.values).toEqual({ name: 'Server' })
  })

  it('falls back to the atom values when updated server state has no values', () => {
    const valuesAtom = createAtom({ name: 'Ada' })
    const form = new InternalFormApi({
      defaultValues: { name: '' },
      valuesAtom,
    })
    form.setFieldValue('name', 'edited')

    form._update({
      defaultValues: { name: '' },
      valuesAtom,
      serverState: {
        values: undefined,
        submissionAttempts: 1,
        validationResults: [],
      },
    })

    expect(form.state.values).toEqual({ name: 'Ada' })
  })

  it('follows the atom only while mounted and catches up on mount', () => {
    const valuesAtom = createAtom({ name: '' })
    const form = new InternalFormApi({
      defaultValues: { name: '' },
      valuesAtom,
    })

    valuesAtom.set({ name: 'before mount' })
    expect(form.state.values).toEqual({ name: '' })

    const unmount = form.mount()
    expect(form.state.values).toEqual({ name: 'before mount' })

    valuesAtom.set({ name: 'mounted' })
    expect(form.state.values).toEqual({ name: 'mounted' })

    unmount()
    valuesAtom.set({ name: 'after unmount' })
    expect(form.state.values).toEqual({ name: 'mounted' })
  })

  it('follows a derived atom', ({ onTestFinished }) => {
    const profile = createAtom({ name: '', visits: 0 })
    const form = new InternalFormApi({
      defaultValues: { name: '' },
      valuesAtom: createAtom(() => ({ name: profile.get().name })),
    })
    onTestFinished(form.mount())

    profile.set({ name: 'Ada', visits: 1 })

    expect(form.state.values).toEqual({ name: 'Ada' })
  })

  it('follows an atom added or replaced by an options update and stops when it is removed', ({
    onTestFinished,
  }) => {
    const first = createAtom({ name: 'first' })
    const second = createAtom({ name: 'second' })
    const form = new InternalFormApi({ defaultValues: { name: '' } })
    onTestFinished(form.mount())

    form._update({ defaultValues: { name: '' }, valuesAtom: first })
    expect(form.state.values).toEqual({ name: 'first' })

    form._update({ defaultValues: { name: '' }, valuesAtom: second })
    first.set({ name: 'stale' })
    expect(form.state.values).toEqual({ name: 'second' })

    form._update({ defaultValues: { name: '' } })
    second.set({ name: 'removed' })
    expect(form.state.values).toEqual({ name: 'second' })
  })

  it('keeps updated defaults out of the values', () => {
    const valuesAtom = createAtom({ name: 'Ada' })
    const form = new InternalFormApi({
      defaultValues: { name: '' },
      valuesAtom,
    })

    form._update({ defaultValues: { name: 'async' }, valuesAtom })

    expect(form.state.values).toEqual({ name: 'Ada' })
    expect(form.defaultValues).toEqual({ name: 'async' })
  })
})

describe('InternalFormApi - reconcileValues', () => {
  it('resets an unedited form to the atom values while preserving defaultValues', ({
    onTestFinished,
  }) => {
    const listener = vi.fn()
    const valuesAtom = createAtom({ name: '' })
    const form = new InternalFormApi({
      defaultValues: { name: '' },
      valuesAtom,
      listeners: [{ triggers: ['reset'], run: listener }],
    })
    onTestFinished(form.mount())
    const field = form._getOrCreateFieldApi({ name: 'name' })
    field._register()
    field.handleBlur()

    valuesAtom.set({ name: 'Ada' })

    expect(form.state).toMatchObject({
      values: { name: 'Ada' },
      isTouched: false,
      isDirty: false,
    })
    expect(form.defaultValues).toEqual({ name: '' })
    expect(listener).toHaveBeenCalledOnce()
  })

  it('keeps edited fields and resets the fields that follow', ({
    onTestFinished,
  }) => {
    const valuesAtom = createAtom({ name: '', email: '' })
    const form = new InternalFormApi({
      defaultValues: { name: '', email: '' },
      valuesAtom,
    })
    onTestFinished(form.mount())
    const name = form._getOrCreateFieldApi({ name: 'name' })
    const email = form._getOrCreateFieldApi({
      name: 'email',
      validators: [{ triggers: ['mount'], run: () => 'Email is required' }],
    })
    name._register()
    email._register()
    name.handleChange('edited')
    email.handleBlur()

    valuesAtom.set({ name: 'Ada', email: 'ada@example.com' })

    expect(form.state.values).toEqual({
      name: 'edited',
      email: 'ada@example.com',
    })
    expect(form.state.isDirty).toBe(true)
    expect(name.meta.isDirty).toBe(true)
    expect(email.meta.isTouched).toBe(false)
    expect(email.errors).toEqual([])
  })

  it('resets the form once the atom matches the kept edits', ({
    onTestFinished,
  }) => {
    const valuesAtom = createAtom({ name: '' })
    const form = new InternalFormApi({
      defaultValues: { name: '' },
      valuesAtom,
    })
    onTestFinished(form.mount())
    form.setFieldValue('name', 'edited')

    valuesAtom.set({ name: 'Ada' })
    expect(form.state.values).toEqual({ name: 'edited' })

    valuesAtom.set({ name: 'edited' })
    expect(form.state.isDirty).toBe(false)

    valuesAtom.set({ name: 'Grace' })
    expect(form.state.values).toEqual({ name: 'Grace' })
  })

  it('leaves an untouched form alone when the atom changes to equal values', ({
    onTestFinished,
  }) => {
    const listener = vi.fn()
    const valuesAtom = createAtom({ name: '' })
    const form = new InternalFormApi({
      defaultValues: { name: '' },
      valuesAtom,
      listeners: [{ triggers: ['reset'], run: listener }],
    })
    onTestFinished(form.mount())

    valuesAtom.set({ name: '' })

    expect(listener).not.toHaveBeenCalled()
  })

  it("replaces edited fields with 'reset'", ({ onTestFinished }) => {
    const valuesAtom = createAtom({ name: '' })
    const form = new InternalFormApi({
      defaultValues: { name: '' },
      valuesAtom,
      reconcileValues: 'reset',
    })
    onTestFinished(form.mount())
    form.setFieldValue('name', 'edited')

    valuesAtom.set({ name: 'Ada' })

    expect(form.state.values).toEqual({ name: 'Ada' })
    expect(form.state.isDirty).toBe(false)
  })

  it('supplies the change to a callback and ignores it on request', ({
    onTestFinished,
  }) => {
    const reconcileValues = vi.fn(() => 'ignore' as const)
    const valuesAtom = createAtom({ name: '' })
    const form = new InternalFormApi({
      defaultValues: { name: '' },
      valuesAtom,
      reconcileValues,
    })
    onTestFinished(form.mount())

    valuesAtom.set({ name: 'Ada' })

    expect(reconcileValues).toHaveBeenCalledWith({
      values: { name: 'Ada' },
      previousValues: { name: '' },
      formApi: form,
    })
    expect(form.state.values).toEqual({ name: '' })
  })
})

describe('InternalFormApi - valuesAtom written by onSubmit', () => {
  it('makes the form pristine and preserves submission state', async ({
    onTestFinished,
  }) => {
    const valuesAtom = createAtom({ name: '' })
    const form = new InternalFormApi({
      defaultValues: { name: '' },
      valuesAtom,
      onSubmit: ({ value }) => valuesAtom.set(value),
    })
    onTestFinished(form.mount())
    form.setFieldValue('name', 'Ada')

    await form.handleSubmit()

    expect(valuesAtom.get()).toEqual({ name: 'Ada' })
    expect(form.state).toMatchObject({
      values: { name: 'Ada' },
      isDirty: false,
      isSubmitSuccessful: true,
      submissionAttempts: 1,
    })
  })

  it('preserves edits made while onSubmit is pending', async ({
    onTestFinished,
  }) => {
    const pending = promiseWithResolvers()
    const valuesAtom = createAtom({ name: '' })
    const form = new InternalFormApi({
      defaultValues: { name: '' },
      valuesAtom,
      reconcileValues: 'reset',
      onSubmit: async ({ value }) => {
        await pending.promise
        valuesAtom.set(value)
      },
    })
    onTestFinished(form.mount())
    form.setFieldValue('name', 'Ad')

    const submission = form.handleSubmit()
    await vi.waitFor(() => expect(form.state.isSubmitting).toBe(true))
    form.setFieldValue('name', 'Ada')
    pending.resolve()
    await submission

    expect(valuesAtom.get()).toEqual({ name: 'Ad' })
    expect(form.state.values).toEqual({ name: 'Ada' })
    expect(form.state.isDirty).toBe(true)
  })

  it('preserves submitted values stored in another shape and follows later changes', async ({
    onTestFinished,
  }) => {
    const valuesAtom = createAtom({ name: '' })
    const form = new InternalFormApi({
      defaultValues: { name: '' },
      valuesAtom,
      onSubmit: ({ value }) => valuesAtom.set({ name: value.name.trim() }),
    })
    onTestFinished(form.mount())
    form.setFieldValue('name', ' Ada ')

    await form.handleSubmit()

    expect(valuesAtom.get()).toEqual({ name: 'Ada' })
    expect(form.state.values).toEqual({ name: ' Ada ' })

    valuesAtom.set({ name: '' })

    expect(form.state.values).toEqual({ name: '' })
  })

  it('reconciles a change made by an onSubmit that returns errors', async ({
    onTestFinished,
  }) => {
    const valuesAtom = createAtom({ name: '' })
    const form = new InternalFormApi({
      defaultValues: { name: '' },
      valuesAtom,
      reconcileValues: 'reset',
      onSubmit: ({ createValidationError }) => {
        valuesAtom.set({ name: 'Server' })
        return createValidationError('Submission failed')
      },
    })
    onTestFinished(form.mount())
    form.setFieldValue('name', 'edited')

    await form.handleSubmit()

    expect(form.state.values).toEqual({ name: 'Server' })
  })

  it('reconciles a change made by an onSubmit that throws', async ({
    onTestFinished,
  }) => {
    const valuesAtom = createAtom({ name: '' })
    const form = new InternalFormApi({
      defaultValues: { name: '' },
      valuesAtom,
      reconcileValues: 'reset',
      onSubmit: () => {
        valuesAtom.set({ name: 'Server' })
        throw new Error('Submission failed')
      },
    })
    onTestFinished(form.mount())
    form.setFieldValue('name', 'edited')

    await expect(form.handleSubmit()).rejects.toThrow('Submission failed')

    expect(form.state.values).toEqual({ name: 'Server' })
  })

  it('preserves edits until every pending onSubmit has settled', async ({
    onTestFinished,
  }) => {
    const pending = [promiseWithResolvers(), promiseWithResolvers()]
    const [first, second] = pending
    const valuesAtom = createAtom({ name: '' })
    const form = new InternalFormApi({
      defaultValues: { name: '' },
      valuesAtom,
      reconcileValues: 'reset',
      onSubmit: async ({ value }) => {
        await pending.shift()!.promise
        valuesAtom.set(value)
      },
    })
    onTestFinished(form.mount())

    form.setFieldValue('name', 'Ad')
    const firstSubmission = form.handleSubmit()
    await vi.waitFor(() => expect(pending).toHaveLength(1))
    form.setFieldValue('name', 'Ada')
    const secondSubmission = form.handleSubmit()
    await vi.waitFor(() => expect(pending).toHaveLength(0))

    first!.resolve()
    await firstSubmission
    expect(form.state.values).toEqual({ name: 'Ada' })

    second!.resolve()
    await secondSubmission
    expect(valuesAtom.get()).toEqual({ name: 'Ada' })
    expect(form.state.isDirty).toBe(false)
  })

  it('preserves the validation of a newer attempt', async ({
    onTestFinished,
  }) => {
    const pendingSubmit = promiseWithResolvers()
    const pendingValidation = promiseWithResolvers()
    const validations = [Promise.resolve(), pendingValidation.promise]
    const valuesAtom = createAtom({ name: '' })
    const onSubmit = vi.fn(async ({ value }: { value: { name: string } }) => {
      valuesAtom.set(value)
      await pendingSubmit.promise
    })
    const form = new InternalFormApi({
      defaultValues: { name: '' },
      valuesAtom,
      validators: [{ run: () => validations.shift()!.then(() => null) }],
      onSubmit,
    })
    onTestFinished(form.mount())
    form.setFieldValue('name', 'Ada')

    const firstSubmission = form.handleSubmit()
    await vi.waitFor(() => expect(onSubmit).toHaveBeenCalledOnce())
    const secondSubmission = form.handleSubmit()
    pendingSubmit.resolve()
    await firstSubmission

    expect(form.state.isSubmitting).toBe(true)
    expect(form.state.isDirty).toBe(true)

    pendingValidation.resolve()
    await secondSubmission

    expect(onSubmit).toHaveBeenCalledTimes(2)
    expect(form.state).toMatchObject({
      isSubmitting: false,
      isSubmitSuccessful: true,
      isDirty: false,
    })
  })
})

describe('InternalFormApi - valuesAtom changes around a submission', () => {
  it('keeps submission and touched state when a derived atom re-emits equal values', async ({
    onTestFinished,
  }) => {
    const table = createAtom({ filters: { search: '' }, page: 1 })
    const valuesAtom = createAtom(() => ({
      search: table.get().filters.search,
    }))
    const form = new InternalFormApi({
      defaultValues: { search: '' },
      valuesAtom,
      onSubmit: ({ value }) =>
        table.set((state) => ({ ...state, filters: value })),
    })
    onTestFinished(form.mount())
    form.setFieldValue('search', 'Ada')
    await form.handleSubmit()

    table.set((state) => ({ ...state, page: 2 }))

    expect(form.state).toMatchObject({
      values: { search: 'Ada' },
      isTouched: true,
      isSubmitSuccessful: true,
      submissionAttempts: 1,
    })
  })

  it('keeps submission state when a new atom with equal values is passed', async ({
    onTestFinished,
  }) => {
    const form = new InternalFormApi({
      defaultValues: { name: '' },
      valuesAtom: createAtom({ name: '' }),
      onSubmit: () => {},
    })
    onTestFinished(form.mount())
    await form.handleSubmit()

    form._update({
      defaultValues: { name: '' },
      valuesAtom: createAtom({ name: '' }),
      onSubmit: () => {},
    })

    expect(form.state).toMatchObject({
      isSubmitSuccessful: true,
      submissionAttempts: 1,
    })
  })

  it('makes matching edits pristine without clearing submission state', async ({
    onTestFinished,
  }) => {
    const valuesAtom = createAtom({ name: '' })
    const form = new InternalFormApi({
      defaultValues: { name: '' },
      valuesAtom,
      onSubmit: () => {},
    })
    onTestFinished(form.mount())
    form.setFieldValue('name', 'Ada')
    await form.handleSubmit()

    valuesAtom.set({ name: 'Ada' })

    expect(form.state).toMatchObject({
      isDirty: false,
      isSubmitSuccessful: true,
      submissionAttempts: 1,
    })
  })

  it('keeps the error of an onSubmit that writes the atom and then fails', async ({
    onTestFinished,
  }) => {
    const valuesAtom = createAtom({ name: '' })
    const form = new InternalFormApi({
      defaultValues: { name: '' },
      valuesAtom,
      onSubmit: ({ value, createValidationError }) => {
        valuesAtom.set(value)
        return createValidationError('Server rejected')
      },
    })
    onTestFinished(form.mount())
    form.setFieldValue('name', 'Ada')

    await form.handleSubmit()

    expect(form.state.values).toEqual({ name: 'Ada' })
    expect(form.state.errors).toHaveLength(1)
    expect(form.state).toMatchObject({
      isSubmitSuccessful: false,
      submissionAttempts: 1,
    })
  })

  it('submits when the atom changes while submit validation is pending', async ({
    onTestFinished,
  }) => {
    const pendingValidation = promiseWithResolvers()
    const valuesAtom = createAtom({ name: '', page: 1 })
    const onSubmit = vi.fn()
    const form = new InternalFormApi({
      defaultValues: { name: '', page: 1 },
      valuesAtom,
      validators: [{ run: () => pendingValidation.promise.then(() => null) }],
      onSubmit,
    })
    onTestFinished(form.mount())

    const submission = form.handleSubmit()
    valuesAtom.set({ name: '', page: 2 })
    pendingValidation.resolve()
    await submission

    expect(onSubmit).toHaveBeenCalledOnce()
    expect(form.state).toMatchObject({
      values: { name: '', page: 2 },
      isSubmitSuccessful: true,
      submissionAttempts: 1,
    })
  })

  it('follows an outside change made while an onSubmit that does not write the atom is pending', async ({
    onTestFinished,
  }) => {
    const pending = promiseWithResolvers()
    const valuesAtom = createAtom({ name: '', other: 'x' })
    const form = new InternalFormApi({
      defaultValues: { name: '', other: 'x' },
      valuesAtom,
      onSubmit: () => pending.promise,
    })
    onTestFinished(form.mount())
    form.setFieldValue('name', 'Ada')

    const submission = form.handleSubmit()
    await vi.waitFor(() => expect(form.state.isSubmitting).toBe(true))
    valuesAtom.set({ name: '', other: 'y' })
    pending.resolve()
    await submission

    expect(form.state.values).toEqual({ name: 'Ada', other: 'y' })

    valuesAtom.set({ name: '', other: 'z' })

    expect(form.state.values).toEqual({ name: 'Ada', other: 'z' })
  })

  it('settles an onSubmit that finishes while the form is unmounted on the next mount', async () => {
    const pending = promiseWithResolvers()
    const valuesAtom = createAtom({ name: '', other: 'x' })
    const onSubmit = vi.fn(
      async ({ value }: { value: { name: string; other: string } }) => {
        await pending.promise
        valuesAtom.set(value)
      },
    )
    const form = new InternalFormApi({
      defaultValues: { name: '', other: 'x' },
      valuesAtom,
      onSubmit,
    })
    const unmount = form.mount()
    form.setFieldValue('name', 'Ada')

    const submission = form.handleSubmit()
    await vi.waitFor(() => expect(onSubmit).toHaveBeenCalled())
    unmount()
    pending.resolve()
    await submission
    valuesAtom.set({ name: 'Ada', other: 'y' })

    const remount = form.mount()
    expect(form.state.values).toEqual({ name: 'Ada', other: 'y' })
    expect(form.state.isDirty).toBe(false)
    remount()
  })
})
