// server/test/compose-tz.test.js — база не нужна: следит, что пояс задан только ботам
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'

const compose = readFileSync(new URL('../../docker-compose.prod.yml', import.meta.url), 'utf8')
const service = (name) => {
  const m = compose.match(new RegExp(`^  ${name}:\\r?\\n([\\s\\S]*?)(?=^  \\w+:\\r?\\n|^volumes:)`, 'm'))
  return m ? m[1] : ''
}

describe('часовой пояс контейнеров', () => {
  it('боты работают по московскому времени', () => {
    for (const s of ['bot', 'maxbot']) expect(service(s)).toMatch(/TZ=Europe\/Moscow/)
  })
  it('api и web пояс не меняют', () => {
    for (const s of ['api', 'web']) expect(service(s)).not.toMatch(/TZ=/)
  })
})
