import { expect, it } from 'vitest'
import { emit, listen } from '../server/context.ts'

it('a late, repeated clean-up of an old connection does not silence a newer one', () => {
  const got: string[] = []
  const offOld = listen('u', () => got.push('old'))
  offOld()
  const offNew = listen('u', () => got.push('new'))
  offOld()
  emit(['u'], 'order')
  offNew()
  emit(['u'], 'order')
  expect(got).toEqual(['new'])
})
