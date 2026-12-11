/**
 * Coffee growing regions, normalised from the free text that recipe
 * sources use for "origin" (many spellings and languages, often with farm
 * names, percentages or several countries in one value).
 *
 * A region is a country ("Ethiopia") or, for producers with distinct and
 * commonly named areas, a country and area ("Ethiopia/Guji"). An area
 * always implies its country.
 */

interface CountryDef {
  /** Other spellings and translations of the country's name. */
  aliases?: string[]
  /** Area name → other spellings, translations and places within it. */
  areas?: Record<string, string[]>
}

const COUNTRIES: Record<string, CountryDef> = {
  Colombia: {
    aliases: ['Columbia', '哥伦比亚', '哥倫比亞', 'コロンビア', 'كولومبيا'],
    areas: {
      Huila: ['慧兰', '惠兰', '蕙兰', 'Pitalito', 'Acevedo'],
      Cauca: ['Popayan', 'Inza', '考卡', 'Sotara'],
      'Valle del Cauca': [],
      Tolima: ['Planadas'],
      Antioquia: [],
      Nariño: ['Narino'],
      Quindío: ['Quindio', 'Armenia'],
      Santander: [],
    },
  },
  Ethiopia: {
    aliases: [
      'Etiopia',
      'Ehiopia',
      'Ethiopian',
      '埃塞俄比亚',
      '衣索比亞',
      '埃塞',
      'エチオピア',
      'إثيوبيا',
      'اثيوبيا',
    ],
    areas: {
      Yirgacheffe: ['Yirgachefe', '耶加雪菲', '耶加雪啡', 'Gedeb', 'Chelbesa'],
      Sidama: ['Sidamo', '西达摩', 'Bensa'],
      Guji: ['古吉', '古姬', 'Hambela', 'Uraga', 'Shakiso', 'Shakisso'],
      Gedeo: [],
      'Bench Maji': ['Bench Sheko', '班其马吉', 'Gesha Village', '瑰夏村'],
      Limu: ['Jimma'],
      Harrar: ['Harar'],
    },
  },
  Kenya: {
    aliases: ['Kenyan', '肯尼亚', '肯亞', 'ケニア', 'كينيا'],
    areas: {
      Nyeri: [],
      Kirinyaga: ['基里尼亚加'],
      "Murang'a": ['Muranga'],
      Kiambu: [],
      Embu: [],
    },
  },
  Panama: {
    aliases: ['Panamá', '巴拿马', '巴拿馬', 'パナマ', 'بنما'],
    areas: { Boquete: ['波奎特'], Volcán: ['Volcan', 'Tierras Altas'] },
  },
  Brazil: {
    aliases: ['Brasil', 'Brazilian', '巴西', 'ブラジル', 'البرازيل'],
    areas: {
      'Minas Gerais': [
        'Cerrado',
        'Sul de Minas',
        'Mantiqueira',
        'Carmo de Minas',
      ],
      'São Paulo': ['Sao Paulo', 'Mogiana'],
      Bahia: [],
      'Espírito Santo': ['Espirito Santo'],
    },
  },
  'Costa Rica': {
    aliases: [
      'Costarica',
      '哥斯达黎加',
      '哥斯大黎加',
      'コスタリカ',
      'كوستاريكا',
    ],
    areas: {
      Tarrazú: ['Tarrazu', 'Tarazzu', 'Dota'],
      'West Valley': [],
      'Central Valley': [],
    },
  },
  Honduras: {
    aliases: ['洪都拉斯', '宏都拉斯', 'ホンジュラス', 'هندوراس'],
    areas: { 'Santa Bárbara': ['Santa Barbara'], Marcala: ['La Paz'] },
  },
  Guatemala: {
    aliases: ['危地马拉', '瓜地馬拉', 'グアテマラ', 'グァテマラ', 'غواتيمالا'],
    areas: { Huehuetenango: [], Antigua: [], Acatenango: [] },
  },
  Ecuador: {
    aliases: ['Eucador', '厄瓜多尔', '厄瓜多', 'エクアドル', 'الإكوادور'],
    areas: { Loja: [], Pichincha: [] },
  },
  Peru: {
    aliases: ['Perú', '秘鲁', '秘魯', 'ペルー', 'بيرو'],
    areas: { Cajamarca: ['Cajamaca', 'Jaén', 'Jaen'], Cusco: ['Cuzco'] },
  },
  Indonesia: {
    aliases: ['印度尼西亚', '印尼', 'インドネシア', 'إندونيسيا'],
    areas: {
      Sumatra: ['Lintong', 'Gayo', 'Aceh', 'Kerinci', 'Mandheling', 'Solok'],
      Java: ['Ijen'],
      Sulawesi: ['Toraja'],
      Bali: ['Kintamani'],
      Flores: [],
    },
  },
  India: {
    aliases: ['印度', 'インド', 'الهند'],
    areas: { Karnataka: ['Chikmagalur', 'Chikkamagaluru', 'Coorg'] },
  },
  Thailand: {
    aliases: ['Thai', 'Thailland', '泰国', '泰國', 'タイ', 'تايلاند'],
    areas: {
      'Chiang Rai': ['Doi Chang', 'Doi Chaang'],
      'Chiang Mai': ['Chiangmai', 'Omkoi'],
    },
  },
  Rwanda: { aliases: ['Nyamasheke', '卢旺达', '盧安達', 'ルワンダ', 'رواندا'] },
  Nicaragua: {
    aliases: ['尼加拉瓜', 'ニカラグア', 'نيكاراغوا'],
    areas: { Jinotega: [], 'Nueva Segovia': ['Dipilto'] },
  },
  Burundi: {
    aliases: ['Brundi', '布隆迪', '蒲隆地', 'ブルンジ', 'بوروندي'],
    areas: { Kayanza: [] },
  },
  'El Salvador': {
    aliases: [
      'Salvador',
      '萨尔瓦多',
      '薩爾瓦多',
      'エルサルバドル',
      'السلفادور',
    ],
    areas: { Chalatenango: [], 'Santa Ana': [] },
  },
  Mexico: {
    aliases: ['México', '墨西哥', 'メキシコ', 'المكسيك'],
    areas: { Chiapas: [], Oaxaca: [], Veracruz: ['Vercruz'] },
  },
  China: {
    aliases: ['中国', '中國'],
    areas: {
      Yunnan: [
        'Yunan',
        '云南',
        '雲南',
        "Pu'er",
        'Puer',
        '普洱',
        'Baoshan',
        '保山',
      ],
    },
  },
  Myanmar: {
    aliases: ['Burma', '缅甸', '緬甸', 'ミャンマー'],
    areas: { Shan: [] },
  },
  Yemen: {
    aliases: ['也门', '葉門', 'イエメン', 'اليمن'],
    areas: { Haraz: [] },
  },
  Uganda: { aliases: ['乌干达', '烏干達', 'ウガンダ', 'أوغندا'] },
  Taiwan: { aliases: ['台灣', '台湾', '臺灣'], areas: { Alishan: ['阿里山'] } },
  Bolivia: { aliases: ['玻利维亚', 'ボリビア', 'Caranavi'] },
  Tanzania: { aliases: ['坦桑尼亚', 'タンザニア', 'تنزانيا'] },
  Vietnam: { aliases: ['Viet Nam', '越南', 'ベトナム'] },
  Laos: { aliases: ['老挝', 'ラオス'] },
  'Papua New Guinea': { aliases: ['PNG', '巴布亚新几内亚'] },
  Jamaica: { aliases: ['牙买加', 'ジャマイカ', 'Blue Mountain', '蓝山'] },
  'Dominican Republic': {},
  Cuba: {},
  Haiti: {},
  Venezuela: {},
  'DR Congo': { aliases: ['Congo', 'DRC'] },
  Malawi: {},
  Zambia: {},
  Philippines: {},
  Nepal: {},
  'Timor-Leste': { aliases: ['East Timor'] },
  'United States': {
    aliases: ['USA'],
    areas: { Hawaii: ['Kona', "Ka'u"] },
  },
}

/** Lower-case and strip accents so "Nariño" and "narino" compare equal. */
function fold(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
}

interface Matcher {
  region: string
  test: (folded: string) => boolean
}

function matcher(region: string, name: string): Matcher {
  const needle = fold(name)
  // Latin names must stand alone as words ("India" is not in "Indonesia").
  // Other scripts have no word spacing, so they match anywhere.
  if (/^[\p{Script=Latin}\p{N}\s'.-]+$/u.test(needle)) {
    const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const pattern = new RegExp(
      `(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`,
      'u',
    )
    return { region, test: (folded) => pattern.test(folded) }
  }
  return { region, test: (folded) => folded.includes(needle) }
}

const MATCHERS: Matcher[] = Object.entries(COUNTRIES).flatMap(
  ([country, def]) => [
    ...[country, ...(def.aliases ?? [])].map((name) => matcher(country, name)),
    ...Object.entries(def.areas ?? {}).flatMap(([area, names]) =>
      [area, ...names].map((name) => matcher(`${country}/${area}`, name)),
    ),
  ],
)

/** Every region this module can produce, countries before their areas. */
export const KNOWN_REGIONS: string[] = Object.entries(COUNTRIES).flatMap(
  ([country, def]) => [
    country,
    ...Object.keys(def.areas ?? {}).map((area) => `${country}/${area}`),
  ],
)

/**
 * The growing regions named in the given texts, e.g.
 * `["Ethiopia", "Ethiopia/Guji"]`. Countries come before their areas, and
 * a blend yields several countries.
 */
export function growingRegions(texts: string[]): string[] {
  const found = new Set<string>()
  for (const text of texts) {
    const folded = fold(text)
    for (const { region, test } of MATCHERS) {
      if (found.has(region) || !test(folded)) continue
      found.add(region)
      const [country] = region.split('/')
      if (country) found.add(country)
    }
  }
  return KNOWN_REGIONS.filter((region) => found.has(region))
}

/** "Guji" for "Ethiopia/Guji"; "Ethiopia" for "Ethiopia". */
export function regionLabel(region: string): string {
  return region.split('/').at(-1) ?? region
}
