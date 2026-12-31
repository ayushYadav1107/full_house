import file from './findings.json'

export const { projects, safer } = file
export type Upgrade = (typeof projects)[number]['upgrades'][number]
export const upgrades: Upgrade[] = projects.flatMap((project) => project.upgrades)
export const projectOf = (upgrade: Upgrade) => projects.find((project) => project.upgrades.includes(upgrade))!.name
export const wentBadly = upgrades.filter((upgrade) => upgrade.result !== 'safe')
