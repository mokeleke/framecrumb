import archive from '../../examples/playwright/checklist.zip'
import en from '../../examples/playwright/steps.json'
import zh from '../../examples/playwright/steps.zh.json'
import { applyRecipe } from '../cli/recipe'
import { fromData } from '../images'
import { importFiles } from '../imports'
import type { Locale } from '../types'

// No remote URLs or user-supplied selectors. Exercise the same trace importer
// and the same copy checks as the CLI on the bundled, reduced checklist trace.
export async function checklist(locale: Locale, signal: AbortSignal, progress: (fraction: number) => void) {
  const file = new File([fromData(archive)], 'checklist.zip', { type: 'application/zip' })
  const { guide } = await importFiles([file], { locale, signal, progress })
  signal.throwIfAborted()
  const { title, steps } = locale === 'zh' ? zh : en
  return applyRecipe(guide, { title, steps })
}
