// Rewrites report.xml.txt from buildReport(): node test/fixtures/write-report.ts
import { writeFileSync } from 'node:fs'
import { buildReport } from './build-report.ts'

writeFileSync(new URL('./report.xml.txt', import.meta.url), buildReport())
