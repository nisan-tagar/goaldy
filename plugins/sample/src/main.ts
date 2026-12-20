// The entry the build bundles: the plugin host runs this file once per job.
import { Plugin, run } from '@goaldy/sdk/plugin'
import { provider } from './provider.ts'

class Sample extends Plugin {
  onload(): void {
    this.registerSyncProvider(provider)
  }
}

run(Sample)
