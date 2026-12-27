import { registerProject } from '../lib/projects.mjs'
import lantern from './lantern.mjs'
import atlas from './atlas.mjs'
import workshop from './workshop.mjs'

for (const project of [lantern, atlas, workshop]) registerProject(project)
