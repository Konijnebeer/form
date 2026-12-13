import React from 'react'
import { expect, it, vi } from 'vitest'
import { render } from 'vitest-browser-react'
import { createAtom } from '../../../src'
import { ValuesAtomForm } from './ValuesAtomForm'

it('follows the atom without rendering the component that owns the form', async () => {
  const valuesAtom = createAtom({ name: 'Ada', email: '' })
  const onRender = vi.fn()
  const screen = await render(
    <ValuesAtomForm valuesAtom={valuesAtom} onRender={onRender} />,
  )
  const name = screen.getByRole('textbox', { name: 'Name' })

  await expect.element(name).toHaveValue('Ada')
  onRender.mockClear()

  valuesAtom.set({ name: 'Grace', email: '' })

  await expect.element(name).toHaveValue('Grace')
  expect(onRender).not.toHaveBeenCalled()
})

it('keeps an edited field while the other fields follow the atom', async () => {
  const valuesAtom = createAtom({ name: '', email: '' })
  const screen = await render(<ValuesAtomForm valuesAtom={valuesAtom} />)
  const name = screen.getByRole('textbox', { name: 'Name' })

  await name.fill('edited')
  valuesAtom.set({ name: 'Ada', email: 'ada@example.com' })

  await expect
    .element(screen.getByRole('textbox', { name: 'Email' }))
    .toHaveValue('ada@example.com')
  await expect.element(name).toHaveValue('edited')
  await expect
    .element(screen.getByRole('status', { name: 'Form dirty' }))
    .toHaveTextContent('true')
})

it('keeps the rendered inputs when its own submission makes the form pristine', async () => {
  const valuesAtom = createAtom({ name: '', email: '' })
  const screen = await render(<ValuesAtomForm valuesAtom={valuesAtom} />)
  const name = screen.getByRole('textbox', { name: 'Name' })
  const dirty = screen.getByRole('status', { name: 'Form dirty' })

  await name.fill('Ada')
  const input = name.element()
  await screen.getByRole('button', { name: 'Submit' }).click()

  await expect.element(dirty).toHaveTextContent('false')
  expect(valuesAtom.get()).toEqual({ name: 'Ada', email: '' })
  expect(name.element()).toBe(input)

  await name.fill('Ada Lovelace')

  await expect.element(name).toHaveValue('Ada Lovelace')
  await expect.element(dirty).toHaveTextContent('true')
})
