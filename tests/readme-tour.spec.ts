import { test, expect } from '@playwright/test'
import { pathToFileURL } from 'node:url'
import { createGuide } from 'framecrumb/playwright'

test('complete a task', async ({ page }, testInfo) => {
  await page.goto(pathToFileURL('examples/playwright/index.html').href)
  const tour = createGuide(page, { title: 'Complete a task' })
  const task = page.getByRole('checkbox', { name: 'Record the walkthrough' })
  await tour.capture('Check off the task', { target: task })
  await task.click()
  await expect(task).toBeChecked()
  await tour.capture('Review the list')
  const project = testInfo.outputPath('tour.crumb')
  await tour.save(project)
  console.log(project)
})
