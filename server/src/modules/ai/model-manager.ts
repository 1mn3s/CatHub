import * as repo from './repository.js'
import { createModelManager } from '../runtime/model-manager.js'

const manager = createModelManager('study', repo)
export const { runtime, cancelModels, pull, removeModel, chooseModel, modelName, authorize, catalogEndpoint } = manager
