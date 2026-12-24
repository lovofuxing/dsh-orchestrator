// Verify the pinned upstream snapshot after installation or a local build (Git-visible paths only).
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync, lstatSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import assert from 'node:assert/strict'

const cwd = fileURLToPath(new URL('../pixoffice/', import.meta.url))
const names = execFileSync('git', ['--no-optional-locks','ls-files','--cached','--others','--exclude-standard','-z','--','.'], {cwd, encoding:'utf8'})
  .split('\0').filter(Boolean).sort()
assert.equal(names.length,1427,'Upstream file count changed')
const digest = createHash('sha256')
for (const name of names) {
  const path = join(cwd,name)
  assert(lstatSync(path).isFile(),name)
  const bytes = readFileSync(path)
  const id = createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex')
  digest.update(name+'\0'+id+'\n')
}
assert.equal(digest.digest('hex'),'551991fde3e43181437d0f20c691069aa763b28cda3370a993f258c5d3f6a496','Upstream paths or bytes changed')
console.log('Pix Office 94ce6060: 1427 original files OK')
