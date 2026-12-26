import type { Locator, Page } from 'playwright'
import type { Buffer } from 'node:buffer'

export interface GuideOptions {
  title: string
  /** Each locator must resolve to one visible element on every captured screen. */
  mask?: readonly Locator[]
}
export interface CaptureOptions {
  /** Place a hotspot at the center of this visible control. No click or scroll is performed. */
  target?: Locator
  /** Additional masks for this step only. */
  mask?: readonly Locator[]
  note?: string
}
export interface Guide {
  /** Capture the current viewport. Await each capture before the next action. */
  capture(title: string, options?: CaptureOptions): Promise<void>
  /** Return an editable .crumb file. Contains screenshots, titles, notes and positions. */
  toBuffer(): Buffer
  /** Write a new .crumb file in an existing directory. Refuses to replace an existing path. */
  save(path: string): Promise<void>
}
export function createGuide(page: Page, options: GuideOptions): Guide
