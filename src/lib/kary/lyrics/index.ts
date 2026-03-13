// Barrel export for lyrics parser subsystem
export * from './ast'
export { parseLyrics, isColor, isHexColor, isNamedColor } from './parser'
export {
	COMMANDS,
	lookupCommand,
	validateCommand,
	validateDocument,
	type CommandDef,
	type ParamDef,
	type ParamType,
} from './commands'
export { LANGUAGE_ID, monarchLanguage, languageConfiguration } from './monarch'
export { THEME_NAME, karyDarkTheme } from './theme'
export { registerLyricsLanguage, updateDiagnostics, updateLayoutDiagnostics } from './language'
export { prepareLines, buildPaddedLines, computeBatchMap } from './layout'
export type { DisplayLine, BatchGroup, Segment } from './layout'
export { computeSegmentEvents, querySegmentSlots } from './slots'
export type { SlotEvent, SlotSnapshot } from './slots'
