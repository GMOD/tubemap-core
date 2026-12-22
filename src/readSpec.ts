import { isNumber, shown } from './values.ts'

import type {
  PlacementHost,
  ReadFacet,
  ReadPredicate,
  TopologyHost,
  TubeMapSpec,
  TubeMapStep,
} from './layout.ts'

export const STEP_TYPES = [
  'merge',
  'unstrand',
] as const satisfies readonly TubeMapStep['type'][]

export const STATS = ['identity', 'band'] as const
export type Stat = (typeof STATS)[number]

export const BOUNDS = ['gte', 'gt', 'lte', 'lt'] as const
export type Bound = (typeof BOUNDS)[number]

export const READ_NUMBER_FIELDS = ['mapping_quality', 'score'] as const
export type ReadNumberField = (typeof READ_NUMBER_FIELDS)[number]
export const READ_TEXT_FIELDS = ['read_group', 'sample_name', 'name'] as const
export type ReadTextField = (typeof READ_TEXT_FIELDS)[number]
export const READ_FLAG_FIELDS = ['is_reverse'] as const
export type ReadFlagField = (typeof READ_FLAG_FIELDS)[number]
export const READ_FILTER_FIELDS = [
  ...READ_NUMBER_FIELDS,
  ...READ_TEXT_FIELDS,
  ...READ_FLAG_FIELDS,
] as const

export const READ_FACET_FIELDS = ['read_group', 'sample_name'] as const
export type ReadFacetField = (typeof READ_FACET_FIELDS)[number]
export const FACET_FIELDS = [...READ_FACET_FIELDS, 'sample', 'walk'] as const
export type FacetField = (typeof FACET_FIELDS)[number]

const NODE_WIDTH_SCALES = ['log', 'identity', 'linear'] as const
const TUBE_WIDTH_SCALES = ['log', 'linear'] as const

export interface SpecProblem {
  path: string
  message: string
}

export type TubeMapHost = TopologyHost & PlacementHost

type Check = (value: unknown, path: string, problems: SpecProblem[]) => boolean

type Plain = Readonly<Record<string, unknown>>

type KeyOf<T> = T extends unknown ? keyof T : never
type Keyed<T> = Record<KeyOf<T>, Check>
type Part<K extends keyof TubeMapSpec> = NonNullable<TubeMapSpec[K]>
type ByValue = { value: number }

const isPlain = (value: unknown): value is Plain =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const isList = (value: unknown): value is readonly unknown[] =>
  Array.isArray(value)

const at = (path: string, key: string) => (path ? `${path}.${key}` : key)

function refuse(problems: SpecProblem[], path: string, message: string) {
  problems.push({ path, message })
  return false
}

const taking =
  (wants: string, holds: (value: unknown) => boolean): Check =>
  (value, path, problems) =>
    holds(value) ||
    refuse(problems, path, `takes ${wants}, not ${shown(value)}`)

const bool = taking('true or false', value => typeof value === 'boolean')
const text = taking('a string', value => typeof value === 'string')
const name = taking(
  'a name',
  value => typeof value === 'string' && value !== '',
)
const amount = taking('a number', isNumber)
const pixels = taking(
  'a number of 0 or more',
  value => isNumber(value) && value >= 0,
)

const zeroThen = (wants: string, holds: (end: number) => boolean) =>
  taking(`0 then ${wants}`, value => {
    const [start, end, ...more] = isList(value) ? value : []
    return start === 0 && isNumber(end) && holds(end) && more.length === 0
  })

const domain = zeroThen('a number above 0', end => end > 0)
const range = zeroThen('a number of 0 or more', end => end >= 0)

const oneOf =
  (
    values: readonly (string | boolean)[],
    hints: Readonly<Record<string, string>> = {},
  ): Check =>
  (value, path, problems) =>
    values.some(known => known === value) ||
    refuse(
      problems,
      path,
      `takes one of ${values.map(shown).join(', ')}, not ${shown(value)}${
        typeof value === 'string' && Object.hasOwn(hints, value)
          ? `: ${hints[value]}`
          : ''
      }`,
    )

const list =
  (item: Check): Check =>
  (value, path, problems) =>
    isList(value)
      ? value
          .map((entry, i) => item(entry, `${path}[${i}]`, problems))
          .every(Boolean)
      : refuse(problems, path, `takes a list, not ${shown(value)}`)

const orNull =
  (check: Check): Check =>
  (value, path, problems) =>
    value === null || check(value, path, problems)

function shape(
  fields: Readonly<Record<string, Check>>,
  {
    required = [],
    named,
  }: { required?: readonly string[]; named?: string } = {},
): Check {
  const checks = new Map(Object.entries(fields))
  const keys = [...checks.keys()].join(', ')
  return (value, path, problems) =>
    isPlain(value)
      ? [
          ...Object.entries(value).map(([key, entry]) => {
            const check = checks.get(key)
            return (
              entry === undefined ||
              (check
                ? check(entry, at(path, key), problems)
                : refuse(
                    problems,
                    at(path, key),
                    `is no key here: ${named ?? (path || 'a spec')} takes ${keys}`,
                  ))
            )
          }),
          ...required.map(
            key =>
              value[key] !== undefined ||
              refuse(problems, at(path, key), 'is required'),
          ),
        ].every(Boolean)
      : refuse(problems, path, `takes an object, not ${shown(value)}`)
}

const where =
  (holds: (value: Plain) => boolean, then: Check, otherwise: Check): Check =>
  (value, path, problems) =>
    (isPlain(value) && holds(value) ? then : otherwise)(value, path, problems)

const both =
  (first: Check, second: Check): Check =>
  (value, path, problems) =>
    [first(value, path, problems), second(value, path, problems)].every(Boolean)

const stating =
  (
    keys: readonly string[],
    wants: string,
    enough: (stated: number) => boolean,
  ): Check =>
  (value, path, problems) =>
    !isPlain(value) ||
    enough(keys.filter(key => value[key] !== undefined).length) ||
    refuse(problems, path, `takes ${wants}`)

const byValue = shape({ value: pixels } satisfies Keyed<ByValue>, {
  named: 'a width by value',
})

// A width by its field, `rest` the keys and name of a scale that is not
// linear, which one stating its field and no type is
function widthChannel(
  field: Check,
  types: readonly string[],
  rest: { keys: Readonly<Record<string, Check>>; named: string },
) {
  const type = oneOf(types)
  const linear = shape({ type, domain, range }, { named: 'a linear scale' })
  const scaleWhere = (isLinear: (scale: Plain) => boolean) =>
    where(isLinear, linear, shape({ type, ...rest.keys }, rest))
  const typed = scaleWhere(scale => scale.type === 'linear')
  const whole = scaleWhere(scale => (scale.type ?? 'linear') === 'linear')
  return where(
    width => width.value !== undefined,
    byValue,
    where(
      width => width.field !== undefined,
      shape({ field, scale: whole }),
      shape({ field, scale: typed }),
    ),
  )
}

const nodeWidth = widthChannel(oneOf(['length']), NODE_WIDTH_SCALES, {
  keys: {},
  named: 'a log or identity scale',
})

const tubeWidth = widthChannel(
  oneOf(['count'], {
    frequency:
      'the field is count since 6.0, as the track field it reads is, which was freq',
  }),
  TUBE_WIDTH_SCALES,
  { keys: { invalid: pixels }, named: 'a log scale' },
)

const step = shape(
  {
    type: oneOf(STEP_TYPES, {
      fold: "a fold is graph-fold's, which a host runs on the graph before the layout",
    }),
  } satisfies Keyed<TubeMapStep>,
  { required: ['type'] },
)

const steps = both(list(step), (value, path, problems) => {
  const places = (isList(value) ? value : []).map(entry =>
    STEP_TYPES.findIndex(type => isPlain(entry) && type === entry.type),
  )
  return places
    .map(
      (place, i) =>
        i === 0 ||
        place === -1 ||
        place > places[i - 1]! ||
        refuse(
          problems,
          `${path}[${i}]`,
          `runs once, in the order ${STEP_TYPES.join(', ')}`,
        ),
    )
    .every(Boolean)
})

const predicateField = oneOf(READ_FILTER_FIELDS)

const MEMBERSHIPS = ['equal', 'oneOf', 'noneOf'] as const

const bounded = both(
  shape(
    { field: predicateField, gte: amount, gt: amount, lte: amount, lt: amount },
    { named: 'a predicate on a number' },
  ),
  stating(BOUNDS, `one or more of ${BOUNDS.join(', ')}`, stated => stated > 0),
)

const among = (member: Check, named: string) =>
  both(
    shape(
      {
        field: predicateField,
        equal: member,
        oneOf: list(member),
        noneOf: list(member),
      },
      { named },
    ),
    stating(
      MEMBERSHIPS,
      `one of ${MEMBERSHIPS.join(', ')}`,
      stated => stated === 1,
    ),
  )

const untested: Check = () => true

const fieldIn = (fields: readonly string[]) => (predicate: Plain) =>
  fields.some(field => field === predicate.field)

const predicate = where(
  fieldIn(READ_NUMBER_FIELDS),
  bounded,
  where(
    fieldIn(READ_TEXT_FIELDS),
    among(orNull(text), 'a predicate on text'),
    where(
      fieldIn(READ_FLAG_FIELDS),
      among(bool, 'a predicate on true or false'),
      shape(
        {
          field: predicateField,
          gte: untested,
          gt: untested,
          lte: untested,
          lt: untested,
          equal: untested,
          oneOf: untested,
          noneOf: untested,
        } satisfies Keyed<ReadPredicate>,
        { required: ['field'] },
      ),
    ),
  ),
)

const spec = shape({
  $schema: text,
  transform: steps,
  nodes: shape({
    encoding: shape({ width: nodeWidth } satisfies Keyed<
      Part<'nodes'>['encoding']
    >),
  } satisfies Keyed<Part<'nodes'>>),
  tubes: shape({
    stat: oneOf(STATS, {
      route:
        'a host bundles walks by route before the layout, each bundle a track with its count',
    }),
    encoding: shape({ strokeWidth: tubeWidth } satisfies Keyed<
      Part<'tubes'>['encoding']
    >),
  } satisfies Keyed<Part<'tubes'>>),
  reads: shape({
    show: bool,
    stat: oneOf(STATS),
    filter: list(predicate),
  } satisfies Keyed<Part<'reads'>>),
  walks: list(
    shape({ name } satisfies Keyed<Part<'walks'>[number]>, {
      required: ['name'],
    }),
  ),
  facet: shape({ field: oneOf(FACET_FIELDS) } satisfies Keyed<Part<'facet'>>, {
    required: ['field'],
  }),
} satisfies Keyed<TubeMapSpec>)

const facetField = oneOf(FACET_FIELDS)

const panel = where(
  facet => facet.reads !== undefined,
  shape(
    { field: oneOf(['sample', 'walk']), reads: oneOf([true]) },
    { required: ['field', 'reads'], named: 'a panel of the reads' },
  ),
  where(
    facet => facet.field === 'walk',
    shape({ field: facetField, key: name }, { required: ['field', 'key'] }),
    shape({ field: facetField, key: orNull(text) } satisfies Keyed<ReadFacet>, {
      required: ['field', 'key'],
    }),
  ),
)

const host = shape(
  {
    charWidth: pixels,
    focusReadNames: orNull(list(text)),
    panel,
  } satisfies Keyed<TubeMapHost>,
  { named: 'a host' },
)

const isSpec = (
  value: unknown,
  problems: SpecProblem[],
): value is TubeMapSpec => spec(value, '', problems)

const isHost = (
  value: unknown,
  problems: SpecProblem[],
): value is TubeMapHost => host(value, '', problems)

function refused(
  subject: string,
  verb: string,
  problems: readonly SpecProblem[],
): never {
  throw new Error(
    `${subject} ${verb} not read: ${problems.map(p => `${p.path || subject} ${p.message}`).join('; ')}`,
  )
}

export function readTubeMapSpec(value: unknown) {
  const problems: SpecProblem[] = []
  return isSpec(value, problems) ? { spec: value } : { problems }
}

export function tubeMapSpecOf(value: unknown) {
  const read = readTubeMapSpec(value)
  return read.spec ?? refused('the spec', 'does', read.problems)
}

export function readTubeMapHost(value: unknown) {
  const problems: SpecProblem[] = []
  return isHost(value, problems) ? { host: value } : { problems }
}

export function tubeMapHostOf(value: unknown) {
  const read = readTubeMapHost(value)
  return read.host ?? refused('the host options', 'do', read.problems)
}
