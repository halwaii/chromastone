import { regexFits, regexFlags, regexMatchLimit, regexOutputLimit, regexPatternLimit, regexTextLimit } from './regex-model.ts'
import type { RegexGroup, RegexJob, RegexResult } from './regex-model.ts'

const supportedFlags = new Set<string>(regexFlags.map(([flag]) => flag))
const captureFieldLimit = 4096
const captureSizeLimit = 128 * 1024
const outputLimitMessage = 'Replacement preview exceeds the 256 KiB limit.'

class PreviewLimitError extends Error {}

function createPreview() {
  const pieces: string[] = []
  let length = 0
  let count = 0
  let cursor = 0

  function append(value: string) {
    if (value === '') return
    length += value.length
    if (length > regexOutputLimit) throw new PreviewLimitError()
    // Keep one array entry per match, even for templates with many small substitutions.
    pieces[count] = (pieces[count] ?? '') + value
  }

  return {
    replace(text: string, match: RegExpExecArray, template: string) {
      const start = match.index
      const end = start + match[0].length
      append(text.slice(cursor, start))
      appendSubstitutions(append, template, text, match, end)
      cursor = end
      count++
    },
    finish(text: string) {
      append(text.slice(cursor))
      const output = pieces.join('')
      if (!regexFits(output, regexOutputLimit)) throw new PreviewLimitError()
      return output
    },
  }
}

function digitAt(text: string, position: number): number {
  const digit = text.charCodeAt(position) - 48
  return digit >= 0 && digit <= 9 ? digit : -1
}

function appendSubstitutions(append: (value: string) => void, template: string, text: string, match: RegExpExecArray, end: number) {
  const lastGroupEnd = match.groups ? template.lastIndexOf('>') : -1
  let cursor = 0
  let dollar = template.indexOf('$')
  while (dollar !== -1) {
    append(template.slice(cursor, dollar))
    cursor = dollar + 1
    const token = template[cursor]
    switch (token) {
      case '$': append('$'); cursor++; break
      case '&': append(match[0]); cursor++; break
      case '`': append(text.slice(0, match.index)); cursor++; break
      case "'": append(text.slice(end)); cursor++; break
      default: {
        if (token === '<' && match.groups && cursor < lastGroupEnd) {
          const groupEnd = template.indexOf('>', cursor + 1)
          append(match.groups[template.slice(cursor + 1, groupEnd)] ?? '')
          cursor = groupEnd + 1
          break
        }
        const first = digitAt(template, cursor)
        const second = digitAt(template, cursor + 1)
        const pair = first * 10 + second
        if (first >= 0 && second >= 0 && pair > 0 && pair < match.length) {
          append(match[pair] ?? '')
          cursor += 2
        } else if (first > 0 && first < match.length) {
          append(match[first] ?? '')
          cursor++
        } else append('$')
      }
    }
    dollar = template.indexOf('$', cursor)
  }
  append(template.slice(cursor))
}

function collectCaptures() {
  let fieldsLeft = captureFieldLimit
  let sizeLeft = captureSizeLimit
  return (match: RegExpExecArray) => {
    const groups: RegexGroup[] = []
    let groupsTruncated = false
    function add(label: string, value: string | undefined) {
      const size = label.length + (value?.length ?? 0)
      if (fieldsLeft === 0 || size > sizeLeft) {
        groupsTruncated = true
        return
      }
      groups.push({ label, value })
      fieldsLeft--
      sizeLeft -= size
    }
    for (let index = 1; index < match.length; index++) add(String(index), match[index])
    for (const [name, value] of Object.entries(match.groups ?? {})) add(name, value)
    return { groups, groupsTruncated }
  }
}

function advanceEmptyMatch(text: string, index: number, unicode: boolean): number {
  return index + (unicode && (text.codePointAt(index) ?? 0) > 0xffff ? 2 : 1)
}

export function runRegexJob({ pattern, flags, text, replacement }: RegexJob): RegexResult {
  if (!regexFits(pattern, regexPatternLimit)) return { error: 'Pattern exceeds the 4 KiB limit.' }
  if (!regexFits(text, regexTextLimit)) return { error: 'Test text exceeds the 64 KiB limit.' }
  if (replacement !== undefined && !regexFits(replacement, regexTextLimit)) return { error: 'Replacement exceeds the 64 KiB limit.' }
  if (flags.length > supportedFlags.size || new Set(flags).size !== flags.length
    || [...flags].some((flag) => !supportedFlags.has(flag))) return { error: 'Choose each supported flag at most once: g, i, m, s, u, y.' }

  let regex: RegExp
  try {
    regex = new RegExp(pattern, flags)
  } catch (error) {
    return { error: error instanceof Error ? error.message : 'Invalid JavaScript regular expression.' }
  }

  const result: Exclude<RegexResult, { error: string }> = { matches: [], moreMatches: false }
  const captures = collectCaptures()
  let preview = replacement === undefined ? null : createPreview()
  for (let match = regex.exec(text); match !== null; match = regex.exec(text)) {
    if (result.matches.length === regexMatchLimit) {
      result.moreMatches = true
      if (replacement !== undefined) result.previewError ??= 'Replacement preview requires 1,000 matches or fewer.'
      preview = null
      break
    }
    result.matches.push({ start: match.index, end: match.index + match[0].length, ...captures(match) })
    if (preview && replacement !== undefined) {
      try {
        preview.replace(text, match, replacement)
      } catch (error) {
        if (!(error instanceof PreviewLimitError)) throw error
        result.previewError = outputLimitMessage
        preview = null
      }
    }
    if (!regex.global) break
    if (match[0] === '') regex.lastIndex = advanceEmptyMatch(text, regex.lastIndex, regex.unicode)
  }
  if (preview) {
    try {
      result.preview = preview.finish(text)
    } catch (error) {
      if (!(error instanceof PreviewLimitError)) throw error
      result.previewError = outputLimitMessage
    }
  }
  return result
}
