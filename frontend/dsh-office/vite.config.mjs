import { fileURLToPath } from 'node:url'
import { releaseAssetsPlugin } from '../pixoffice/scripts/assets/release.mjs'
import { groups, samples } from './examples.mjs'

const root = fileURLToPath(new URL('.', import.meta.url))
export default ({ mode }) => ({
  root, base: './', publicDir: fileURLToPath(new URL('../pixoffice/public', import.meta.url)),
  plugins: [releaseAssetsPlugin('office'), {
    name: 'synthetic-office-checks',
    resolveId(id) { if (id === 'virtual:office-example') return '\0' + id },
    load(id) {
      if (id !== '\0virtual:office-example') return
      const data = mode === 'cases' ? { groups,samples } : {
        groups:[['多方复核','customerAndSeat']],samples:{customerAndSeat:samples.customerAndSeat},
      }
      return 'export default ' + JSON.stringify(data)
    },
  }],
  build: { outDir: mode === 'cases' ? 'dist-cases' : 'dist' },
})
