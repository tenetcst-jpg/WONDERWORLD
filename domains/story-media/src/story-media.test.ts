import { describe, expect, it } from 'vitest';
import { CharacterContinuityEngine } from './continuity.js';
describe('CharacterContinuityEngine',()=>{it('is deterministic for a story character',()=>{const engine=new CharacterContinuityEngine();const input={characterId:'hero',name:'Kaira',visualContinuity:'curly dark hair and a moon pin'};expect(engine.create(input,'story_1')).toEqual(engine.create(input,'story_1'));});});
