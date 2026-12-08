// The "Les cousins" case: a menu mixing a story screen and a dead-end choice.
import { newPack, validate, CONTROLS } from '../src/lib/pack'
import { addNext, addOption, fixMenus } from '../src/editor/ops'

const assert = (c: unknown, m: string) => { if (!c) { console.error('FAIL', m); process.exit(1) } else console.log('ok  ', m) }
const pack = newPack('Les cousins')
const s = pack.story
const cover = s.stageNodes[0]
cover.image = 'c.png'
cover.audio = 'c.mp3'
// Old behaviour, rebuilt by hand: suite (story screen) + a raw menu option.
const story = addNext(s, cover.uuid, 'suite')
const suite = s.actionNodes[0]
const castle = { ...s.stageNodes[1], uuid: 'castle', name: 'Château', controlSettings: { ...CONTROLS.menu }, okTransition: null }
s.stageNodes.push(castle)
suite.options.push('castle')
const errors = validate(pack).filter((i) => i.level === 'error')
assert(errors.some((e) => e.fixable && e.node === story), 'story screen inside a menu is reported (fixable)')
assert(validate(pack).some((e) => e.level === 'warning' && e.node === 'castle' && /ne mène à rien/.test(e.message)), 'dead-end choice is a warning')
assert(fixMenus(s) === 1, 'fixMenus wraps the story screen in a choice screen')
const menu = s.actionNodes[0]
const choice = s.stageNodes.find((x) => x.uuid === menu.options[0])!
assert(choice.controlSettings.wheel && !choice.controlSettings.autoplay && choice.okTransition, 'first option is now a choice leading to the story')
assert(s.actionNodes.find((a) => a.id === choice.okTransition!.actionNode)!.options[0] === story, 'the choice leads to the original story')

// New behaviour: adding an option to a "next screen" builds a proper menu straight away.
const p2 = newPack('Neuf')
const st = p2.story
const first = addNext(st, st.stageNodes[0].uuid, 'suite')
addOption(st, st.actionNodes[0].id)
const opts = st.actionNodes[0].options.map((id) => st.stageNodes.find((x) => x.uuid === id)!)
assert(opts.length === 2 && opts.every((o) => o.controlSettings.wheel && !o.controlSettings.autoplay), 'addOption on a suite gives two choice screens')
assert(st.actionNodes.some((a) => a.options[0] === first), 'the original story is kept behind its choice')
