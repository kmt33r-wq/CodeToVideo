import type { TemplateId } from '../types/studio';

export interface PythonTemplateEntry {
  id: TemplateId;
  filename: string;
  url: string;
  title: string;
  englishName: string;
  category: string;
  description: string;
  defaultSignature: string;
  accent?: string;
}

const BASE = import.meta.env.BASE_URL;

/**
 * Single-file Python template registry.
 * Each template is one standalone, unchanged Python file executed in Pyodide.
 */
export const PYTHON_TEMPLATES: PythonTemplateEntry[] = [
  {
    id: 'peony-vase',
    filename: 'peony_bouquet.py',
    url: `${BASE}assets/aistudio/peony_bouquet_8fc853fe.py?v=2`,
    title: 'باقة الفاوانيا (Python)',
    englishName: 'Peony Bouquet',
    category: 'باقات',
    description:
      'يُشغَّل ملف بايثون الأصلي كما هو دون تعديل داخل المتصفح عبر Pyodide (مع numpy و pillow و DejaVuSansMono.ttf) مع شريط الكود والتوقيع.',
    defaultSignature: 'ahm3d.dev',
    accent: '#d9587a',
  },
  {
    id: 'particle-butterfly',
    filename: 'morpho_butterfly.py',
    url: `${BASE}assets/aistudio/morpho_butterfly.py?v=4`,
    title: 'فراشة المورفو المضيئة',
    englishName: 'Morpho Butterfly',
    category: 'طبيعة',
    description:
      'ملف بايثون مستقل بنفس أسلوب الحروف والـ Bloom: أجنحة قزحية زرقاء بعروق بارزة وحواف مخملية ونقاط لؤلؤية وحركة رفرفة ثلاثية الأبعاد.',
    defaultSignature: 'ahm3d.dev',
    accent: '#38bdf8',
  },
  {
    id: 'sakura-branch',
    filename: 'sakura_branch.py',
    url: `${BASE}assets/aistudio/sakura_branch.py?v=3`,
    title: 'غصن الساكورا المزهر',
    englishName: 'Sakura Branch',
    category: 'أزهار',
    description:
      'غصن كرز منحوت تكسوه أزهار ساكورا خماسية البتلات مع أسدية ذهبية وبتلات تتساقط بانسيابية تحت توهّج وردي ناعم.',
    defaultSignature: 'ahm3d.dev',
    accent: '#f48fb1',
  },
  {
    id: 'lotus-pond',
    filename: 'lotus_pond.py',
    url: `${BASE}assets/aistudio/lotus_pond.py?v=3`,
    title: 'زهرة اللوتس المضيئة',
    englishName: 'Glowing Lotus Pond',
    category: 'أزهار',
    description:
      'ثلاث طبقات من بتلات اللوتس الوردية فوق أوراق زنبق زمردية وتموّجات ماء متّسعة مع قلب ذهبي مضيء.',
    defaultSignature: 'ahm3d.dev',
    accent: '#34d399',
  },
  {
    id: 'rose',
    filename: 'crimson_rose.py',
    url: `${BASE}assets/aistudio/crimson_rose.py?v=3`,
    title: 'الوردة القرمزية المخملية',
    englishName: 'Crimson Velvet Rose',
    category: 'أزهار',
    description:
      'وردة قرمزية بـ 22 طبقة بتلات مرتّبة حلزونيًا وساق مقوّس وأوراق مسنّنة مع إضاءة مخملية وذرات ضوء ذهبية.',
    defaultSignature: 'ahm3d.dev',
    accent: '#fb4f68',
  },
  {
    id: 'snowy-pine',
    filename: 'snowy_pine.py',
    url: `${BASE}assets/aistudio/snowy_pine.py?v=3`,
    title: 'شجرة الصنوبر الثلجية',
    englishName: 'Snowy Pine Tree',
    category: 'أشجار',
    description:
      'شجرة صنوبر شتوية بطبقات أغصان مكسوة بالثلوج وأضواء دافئة ونجمة مضيئة وتساقط ثلج مستمر.',
    defaultSignature: 'ahm3d.dev',
    accent: '#6ee7b7',
  },
  {
    id: 'crystal-snowflake',
    filename: 'crystal_snowflake.py',
    url: `${BASE}assets/aistudio/crystal_snowflake.py?v=3`,
    title: 'ندفة الثلج البلورية',
    englishName: 'Crystal Snowflake',
    category: 'تلج',
    description:
      'بلورة ثلج سداسية متماثلة بأذرع ريشية ونقش جليدي متدرّج ودوران هادئ وسط غبار ثلجي لامع.',
    defaultSignature: 'ahm3d.dev',
    accent: '#7dd3fc',
  },
  {
    id: 'rose-bouquet',
    filename: 'rose_bouquet.py',
    url: `${BASE}assets/aistudio/rose_bouquet.py?v=1`,
    title: 'باقة الورد الملكية',
    englishName: 'Royal Rose Bouquet',
    category: 'باقات',
    description:
      'باقة فاخرة من ١١ وردة مخملية متعددة الطبقات ملفوفة بورق كريمي وفيونكة ساتان حمراء مع ذرات ذهب وبتلات متساقطة.',
    defaultSignature: 'ahm3d.dev',
    accent: '#fb7185',
  },
  {
    id: 'snowy-village',
    filename: 'snowy_village.py',
    url: `${BASE}assets/aistudio/snowy_village.py?v=1`,
    title: 'القرية الثلجية',
    englishName: 'Snowy Alpine Village',
    category: 'قرى',
    description:
      'أكواخ جبلية بأسقف ثلجية ونوافذ دافئة مضيئة وسط غابات الصنوبر تحت هلال وشفق قطبي ودخان مدافئ وتساقط ثلج مستمر.',
    defaultSignature: 'ahm3d.dev',
    accent: '#93c5fd',
  },
  {
    id: 'rainy-boat',
    filename: 'rainy_boat.py',
    url: `${BASE}assets/aistudio/rainy_boat.py?v=1`,
    title: 'قارب في بحر وأمطار',
    englishName: 'Rainy Sea Boat',
    category: 'مطر',
    description:
      'قارب شراعي خشبي بفانوس كهرماني دافئ يتأرجح فوق أمواج الليل المظلمة مع أمطار مائلة وتموّجات ماء وانعكاس قمر.',
    defaultSignature: 'ahm3d.dev',
    accent: '#38bdf8',
  },
  {
    id: 'rain-dance',
    filename: 'rain_dance.py',
    url: `${BASE}assets/aistudio/rain_dance.py?v=1`,
    title: 'رقصة تحت المطر',
    englishName: 'Dance in the Rain',
    category: 'رومانسي',
    description:
      'ثنائي يرقص الفالس تحت هالة عمود شارع دافئ في المطر مع فستان قرمزي متمايل وانعكاس مضيء على الأرض المبللة.',
    defaultSignature: 'ahm3d.dev',
    accent: '#fbbf24',
  },
  {
    id: 'rain-embrace',
    filename: 'rain_embrace.py',
    url: `${BASE}assets/aistudio/rain_embrace.py?v=1`,
    title: 'عناق تحت المطر',
    englishName: 'Embrace in the Rain',
    category: 'رومانسي',
    description:
      'ثنائي يتعانق بدفء تحت مظلة شفافة متوهجة وسط المطر مع قطرات تتساقط من أطرافها وأضواء بوكيه ليلية حالمة.',
    defaultSignature: 'ahm3d.dev',
    accent: '#c084fc',
  },
];

export const DEFAULT_PYTHON_TEMPLATE = PYTHON_TEMPLATES[0];

const sourceCache = new Map<string, string>();

export function getPythonTemplateEntry(id: TemplateId): PythonTemplateEntry | undefined {
  return PYTHON_TEMPLATES.find((t) => t.id === id);
}

export async function loadPythonTemplateSource(entry: PythonTemplateEntry): Promise<string> {
  const cached = sourceCache.get(entry.url);
  if (cached !== undefined) {
    return cached;
  }
  const res = await fetch(entry.url);
  if (!res.ok) {
    throw new Error(`تعذر تحميل ملف بايثون (${res.status}): ${entry.url}`);
  }
  const text = await res.text();
  sourceCache.set(entry.url, text);
  return text;
}
