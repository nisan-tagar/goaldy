// The entry the build bundles: the plugin host runs this file once per job.
import './tz.ts' // first, before the library reads the process zone
import { Plugin, run } from '@goaldy/sdk/plugin'
import { realDeps } from './library.ts'
import { makeProvider } from './provider.ts'

class IsraeliBanks extends Plugin {
  onload(): void {
    this.registerSyncProvider(makeProvider(realDeps()))
  }
}

run(IsraeliBanks)
