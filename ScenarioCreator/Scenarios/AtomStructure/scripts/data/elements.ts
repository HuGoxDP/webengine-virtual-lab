// scripts/data/elements.ts
// ============================================================
// Elements 1…118, H through Og: the whole periodic table, all seven periods.
//
// The catalogue stopped at krypton, which covers every shell diagram a school
// course draws. It now runs to oganesson, because the table it feeds is the
// full one — and the one-line facts are what make it worth teaching from.
//
// `shells` and `config` are LITERAL DATA, never generated from the aufbau rule.
// Chromium is [Ar] 3d⁵ 4s¹ and copper is [Ar] 3d¹⁰ 4s¹ — a generated table is
// wrong at exactly the two elements a teacher points at. Past krypton the
// exceptions multiply: Nb, Mo, Ru, Rh, Pd, Ag, Pt, Au and Lr all depart from
// the rule, so a generator would get every one of them wrong.
//
// `neutrons` is the count in the most abundant isotope, also literal. The
// tempting shortcut `round(mass) − z` gives the right answer for most elements
// and the wrong one for Ni, Cu, Zn, Ge, Se and Br, where the abundance-weighted
// mass rounds past the dominant isotope.
//
// `mass` is the CIAAW abridged standard atomic weight — measured, not 2×z. For
// the 34 elements that have no standard weight (Tc, Pm, and Po through Og apart
// from Th, Pa and U) the number is the mass number of the most stable isotope,
// as printed in the IUPAC table: a whole number, not a weight.
//
// Elements 109…118 (Mt through Og) are calculated or predicted: their
// configurations rest on theory and a handful of atoms, not on measurement.
//
// Sources, read 2026-11-30 and checked in `code-foundations/V3/research.md`:
//   * standard atomic weights — CIAAW abridged atomic weights,
//     https://ciaaw.org/abridged-atomic-weights.htm
//   * neutron counts — CIAAW isotopic abundances,
//     https://ciaaw.org/isotopic-abundances.htm
//   * `shells`, `config` and `category` — PubChem Periodic Table, which prints
//     the NIST configurations, https://pubchem.ncbi.nlm.nih.gov/periodic-table
//   * isotope mass numbers — IUPAC Periodic Table of 4 May 2022
//   * Lr after NIST ASD (7s² 7p¹, where PubChem prints 6d¹)
//   * Ukrainian names — uk.wikipedia
//   * `block` — IUPAC 2021 provisional group 3: f is 57–70 and 89–102, while
//     Lu and Lr are d.
// ============================================================
import { Color } from "WebEngineTS";

export type CategoryKey =
    | "alkali" | "alkaline" | "transition" | "postTransition"
    | "metalloid" | "nonmetal" | "halogen" | "noble"
    | "lanthanide" | "actinide";

/** Table colouring, and the word shown in the info panel. */
export const CATEGORY: Record<CategoryKey, { label: string; color: Color }> = {
    alkali:         { label: "Лужний метал",         color: new Color(0.85, 0.35, 0.30, 1) },
    alkaline:       { label: "Лужноземельний метал", color: new Color(0.90, 0.58, 0.28, 1) },
    transition:     { label: "Перехідний метал",     color: new Color(0.86, 0.76, 0.35, 1) },
    postTransition: { label: "Постперехідний метал", color: new Color(0.42, 0.62, 0.45, 1) },
    metalloid:      { label: "Металоїд",             color: new Color(0.35, 0.66, 0.62, 1) },
    nonmetal:       { label: "Неметал",              color: new Color(0.33, 0.55, 0.85, 1) },
    halogen:        { label: "Галоген",              color: new Color(0.55, 0.45, 0.85, 1) },
    noble:          { label: "Інертний газ",         color: new Color(0.75, 0.40, 0.68, 1) },
    lanthanide:     { label: "Лантаноїд",            color: new Color(0.62, 0.45, 0.32, 1) },
    actinide:       { label: "Актиноїд",             color: new Color(0.72, 0.42, 0.50, 1) },
};

export interface ElementInfo {
    /** Proton count. Also the index into {@link ELEMENTS}, plus one. */
    z: number;
    symbol: string;
    /** Ukrainian (IUPAC-Ukrainian) name. */
    name: string;
    /**
     * CIAAW abridged standard atomic weight — measured, not 2×z. For the 34
     * elements that have none, the mass number of the most stable isotope.
     */
    mass: number;
    /** Neutrons in the most abundant isotope. */
    neutrons: number;
    /** K…Q occupancy, one entry per shell. Must sum to z. */
    shells: number[];
    config: string;
    group: number;
    period: number;
    block: "s" | "p" | "d" | "f";
    category: CategoryKey;
    /** One sentence, shown in the info panel. */
    fact: string;
}

// Full configurations up to calcium, [Ar] shorthand past it — which is both
// what the panel has room for and what a textbook prints for the d-block.
export const ELEMENTS: ElementInfo[] = [
    { z: 1, symbol: "H", name: "Гідроген", mass: 1.008, neutrons: 0, shells: [1],
      config: "1s¹", group: 1, period: 1, block: "s", category: "nonmetal",
      fact: "Найпоширеніший елемент у Всесвіті. У ядрі звичайного Гідрогену немає жодного нейтрона — це єдиний такий випадок." },
    { z: 2, symbol: "He", name: "Гелій", mass: 4.0026, neutrons: 2, shells: [2],
      config: "1s²", group: 18, period: 1, block: "s", category: "noble",
      fact: "Другий за поширеністю у Всесвіті, але на Землі рідкісний: він настільки легкий, що назавжди залишає атмосферу." },
    { z: 3, symbol: "Li", name: "Літій", mass: 6.94, neutrons: 4, shells: [2, 1],
      config: "1s² 2s¹", group: 1, period: 2, block: "s", category: "alkali",
      fact: "Найлегший метал — плаває навіть у гасі. Основа акумуляторів смартфонів та електромобілів." },
    { z: 4, symbol: "Be", name: "Берилій", mass: 9.0122, neutrons: 5, shells: [2, 2],
      config: "1s² 2s²", group: 2, period: 2, block: "s", category: "alkaline",
      fact: "Майже прозорий для рентгенівських променів, тому з нього роблять вікна рентгенівських трубок." },
    { z: 5, symbol: "B", name: "Бор", mass: 10.81, neutrons: 6, shells: [2, 3],
      config: "1s² 2s² 2p¹", group: 13, period: 2, block: "p", category: "metalloid",
      fact: "Боровмісне скло витримує різкі перепади температури — саме з нього роблять лабораторний посуд." },
    { z: 6, symbol: "C", name: "Карбон", mass: 12.011, neutrons: 6, shells: [2, 4],
      config: "1s² 2s² 2p²", group: 14, period: 2, block: "p", category: "nonmetal",
      fact: "Утворює більше сполук, ніж усі інші елементи разом: на ньому побудована вся органічна хімія." },
    { z: 7, symbol: "N", name: "Нітроген", mass: 14.007, neutrons: 7, shells: [2, 5],
      config: "1s² 2s² 2p³", group: 15, period: 2, block: "p", category: "nonmetal",
      fact: "78 % повітря. Потрійний зв'язок у молекулі N₂ настільки міцний, що газ поводиться майже як інертний." },
    { z: 8, symbol: "O", name: "Оксиген", mass: 15.999, neutrons: 8, shells: [2, 6],
      config: "1s² 2s² 2p⁴", group: 16, period: 2, block: "p", category: "nonmetal",
      fact: "Основа дихання і найпоширеніший елемент земної кори. У формі O₃ захищає планету від ультрафіолету." },
    { z: 9, symbol: "F", name: "Флуор", mass: 18.998, neutrons: 10, shells: [2, 7],
      config: "1s² 2s² 2p⁵", group: 17, period: 2, block: "p", category: "halogen",
      fact: "Найелектронегативніший елемент: відбирає електрони навіть у благородних газів." },
    { z: 10, symbol: "Ne", name: "Неон", mass: 20.180, neutrons: 10, shells: [2, 8],
      config: "1s² 2s² 2p⁶", group: 18, period: 2, block: "p", category: "noble",
      fact: "Червоно-помаранчеве світло рекламних трубок — це саме неон. Завершена восьмиелектронна оболонка робить його інертним." },
    { z: 11, symbol: "Na", name: "Натрій", mass: 22.990, neutrons: 12, shells: [2, 8, 1],
      config: "1s² 2s² 2p⁶ 3s¹", group: 1, period: 3, block: "s", category: "alkali",
      fact: "Настільки активний, що зберігається під шаром гасу. Віддавши один електрон, стає йоном звичайної солі." },
    { z: 12, symbol: "Mg", name: "Магній", mass: 24.305, neutrons: 12, shells: [2, 8, 2],
      config: "1s² 2s² 2p⁶ 3s²", group: 2, period: 3, block: "s", category: "alkaline",
      fact: "Горить сліпучо-білим полум'ям. Атом магнію стоїть у центрі молекули хлорофілу." },
    { z: 13, symbol: "Al", name: "Алюміній", mass: 26.982, neutrons: 14, shells: [2, 8, 3],
      config: "1s² 2s² 2p⁶ 3s² 3p¹", group: 13, period: 3, block: "p", category: "postTransition",
      fact: "Найпоширеніший метал земної кори. У XIX столітті коштував дорожче за золото, бо його важко було виділити." },
    { z: 14, symbol: "Si", name: "Силіцій", mass: 28.085, neutrons: 14, shells: [2, 8, 4],
      config: "1s² 2s² 2p⁶ 3s² 3p²", group: 14, period: 3, block: "p", category: "metalloid",
      fact: "Основа всієї електроніки й більшої частини земної кори — від піску до гірського кришталю." },
    { z: 15, symbol: "P", name: "Фосфор", mass: 30.974, neutrons: 16, shells: [2, 8, 5],
      config: "1s² 2s² 2p⁶ 3s² 3p³", group: 15, period: 3, block: "p", category: "nonmetal",
      fact: "Білий фосфор світиться у темряві й самозаймається на повітрі. Входить до складу ДНК і кісток." },
    { z: 16, symbol: "S", name: "Сульфур", mass: 32.06, neutrons: 16, shells: [2, 8, 6],
      config: "1s² 2s² 2p⁶ 3s² 3p⁴", group: 16, period: 3, block: "p", category: "nonmetal",
      fact: "Відомий з давнини як «горюча сірка». Входить до складу двох амінокислот і тримає форму білків." },
    { z: 17, symbol: "Cl", name: "Хлор", mass: 35.45, neutrons: 18, shells: [2, 8, 7],
      config: "1s² 2s² 2p⁶ 3s² 3p⁵", group: 17, period: 3, block: "p", category: "halogen",
      fact: "Жовто-зелений отруйний газ, який у сполуці з натрієм стає їстівним. Йому бракує одного електрона до восьмірки." },
    { z: 18, symbol: "Ar", name: "Аргон", mass: 39.948, neutrons: 22, shells: [2, 8, 8],
      config: "1s² 2s² 2p⁶ 3s² 3p⁶", group: 18, period: 3, block: "p", category: "noble",
      fact: "Майже 1 % повітря. Ним заповнюють лампи розжарювання, щоб не згоряла вольфрамова нитка." },
    { z: 19, symbol: "K", name: "Калій", mass: 39.098, neutrons: 20, shells: [2, 8, 8, 1],
      config: "1s² 2s² 2p⁶ 3s² 3p⁶ 4s¹", group: 1, period: 4, block: "s", category: "alkali",
      fact: "Разом з натрієм створює електричний імпульс у нервах. Зверніть увагу: 4s заповнюється раніше за 3d." },
    { z: 20, symbol: "Ca", name: "Кальцій", mass: 40.078, neutrons: 20, shells: [2, 8, 8, 2],
      config: "1s² 2s² 2p⁶ 3s² 3p⁶ 4s²", group: 2, period: 4, block: "s", category: "alkaline",
      fact: "Основа кісток, черепашок і мармуру. У земній корі — п'ятий за поширеністю елемент." },
    { z: 21, symbol: "Sc", name: "Скандій", mass: 44.956, neutrons: 24, shells: [2, 8, 9, 2],
      config: "[Ar] 3d¹ 4s²", group: 3, period: 4, block: "d", category: "transition",
      fact: "Перший d-елемент. Настільки розсіяний у природі, що концентрованих руд практично не існує." },
    { z: 22, symbol: "Ti", name: "Титан", mass: 47.867, neutrons: 26, shells: [2, 8, 10, 2],
      config: "[Ar] 3d² 4s²", group: 4, period: 4, block: "d", category: "transition",
      fact: "Міцний, як сталь, але майже вдвічі легший, і не боїться морської води." },
    { z: 23, symbol: "V", name: "Ванадій", mass: 50.942, neutrons: 28, shells: [2, 8, 11, 2],
      config: "[Ar] 3d³ 4s²", group: 5, period: 4, block: "d", category: "transition",
      fact: "Додають до сталі, щоб вона витримувала удари: з ванадієвої сталі роблять інструмент." },
    { z: 24, symbol: "Cr", name: "Хром", mass: 51.996, neutrons: 28, shells: [2, 8, 13, 1],
      config: "[Ar] 3d⁵ 4s¹", group: 6, period: 4, block: "d", category: "transition",
      fact: "ВИНЯТОК із правила заповнення: 3d⁵ 4s¹, а не 3d⁴ 4s². Наполовину заповнена d-оболонка вигідніша за пару в 4s." },
    { z: 25, symbol: "Mn", name: "Манган", mass: 54.938, neutrons: 30, shells: [2, 8, 13, 2],
      config: "[Ar] 3d⁵ 4s²", group: 7, period: 4, block: "d", category: "transition",
      fact: "Без нього сталь була б крихкою. У природі — руда піролюзит, відома ще з кам'яного віку як чорна фарба." },
    { z: 26, symbol: "Fe", name: "Ферум", mass: 55.845, neutrons: 30, shells: [2, 8, 14, 2],
      config: "[Ar] 3d⁶ 4s²", group: 8, period: 4, block: "d", category: "transition",
      fact: "Ядро Землі здебільшого залізне. У гемоглобіні саме атом заліза захоплює й переносить кисень." },
    { z: 27, symbol: "Co", name: "Кобальт", mass: 58.933, neutrons: 32, shells: [2, 8, 15, 2],
      config: "[Ar] 3d⁷ 4s²", group: 9, period: 4, block: "d", category: "transition",
      fact: "Дає склу та кераміці глибокий синій колір — той самий «кобальтовий»." },
    { z: 28, symbol: "Ni", name: "Нікель", mass: 58.693, neutrons: 30, shells: [2, 8, 16, 2],
      config: "[Ar] 3d⁸ 4s²", group: 10, period: 4, block: "d", category: "transition",
      fact: "Монети, акумулятори та жароміцні сплави турбін. Разом із залізом складає ядро планети." },
    { z: 29, symbol: "Cu", name: "Купрум", mass: 63.546, neutrons: 34, shells: [2, 8, 18, 1],
      config: "[Ar] 3d¹⁰ 4s¹", group: 11, period: 4, block: "d", category: "transition",
      fact: "ВИНЯТОК із правила заповнення: 3d¹⁰ 4s¹. Перший метал, який людина навчилася обробляти." },
    { z: 30, symbol: "Zn", name: "Цинк", mass: 65.38, neutrons: 34, shells: [2, 8, 18, 2],
      config: "[Ar] 3d¹⁰ 4s²", group: 12, period: 4, block: "d", category: "transition",
      fact: "Захищає сталь від іржі. Необхідний для роботи сотень ферментів людського організму." },
    { z: 31, symbol: "Ga", name: "Галій", mass: 69.723, neutrons: 38, shells: [2, 8, 18, 3],
      config: "[Ar] 3d¹⁰ 4s² 4p¹", group: 13, period: 4, block: "p", category: "postTransition",
      fact: "Плавиться просто в долоні — температура плавлення лише 29.8 °C." },
    { z: 32, symbol: "Ge", name: "Германій", mass: 72.630, neutrons: 42, shells: [2, 8, 18, 4],
      config: "[Ar] 3d¹⁰ 4s² 4p²", group: 14, period: 4, block: "p", category: "metalloid",
      fact: "Саме з германію зробили перший транзистор — кремній прийшов пізніше." },
    { z: 33, symbol: "As", name: "Арсен", mass: 74.922, neutrons: 42, shells: [2, 8, 18, 5],
      config: "[Ar] 3d¹⁰ 4s² 4p³", group: 15, period: 4, block: "p", category: "metalloid",
      fact: "Класична отрута детективних романів і водночас важлива домішка у напівпровідниках." },
    { z: 34, symbol: "Se", name: "Селен", mass: 78.971, neutrons: 46, shells: [2, 8, 18, 6],
      config: "[Ar] 3d¹⁰ 4s² 4p⁴", group: 16, period: 4, block: "p", category: "nonmetal",
      fact: "Потрібен організму в мікродозах, у більших — отруйний. Змінює опір на світлі, тому працював у фотоелементах." },
    { z: 35, symbol: "Br", name: "Бром", mass: 79.904, neutrons: 44, shells: [2, 8, 18, 7],
      config: "[Ar] 3d¹⁰ 4s² 4p⁵", group: 17, period: 4, block: "p", category: "halogen",
      fact: "Єдиний неметал, рідкий за кімнатної температури. Назва означає «сморід»." },
    { z: 36, symbol: "Kr", name: "Криптон", mass: 83.798, neutrons: 48, shells: [2, 8, 18, 8],
      config: "[Ar] 3d¹⁰ 4s² 4p⁶", group: 18, period: 4, block: "p", category: "noble",
      fact: "Інертний, але не абсолютно: з фтором усе-таки утворює сполуки. Довгий час його лінією визначали метр." },
    { z: 37, symbol: "Rb", name: "Рубідій", mass: 85.468, neutrons: 48, shells: [2, 8, 18, 8, 1],
      config: "[Kr] 5s¹", group: 1, period: 5, block: "s", category: "alkali",
      fact: "Назву дістав від червоних ліній у спектрі. Плавиться при 39 °C і займається на повітрі." },
    { z: 38, symbol: "Sr", name: "Стронцій", mass: 87.62, neutrons: 50, shells: [2, 8, 18, 8, 2],
      config: "[Kr] 5s²", group: 2, period: 5, block: "s", category: "alkaline",
      fact: "Його солі забарвлюють феєрверки в яскраво-червоний колір." },
    { z: 39, symbol: "Y", name: "Ітрій", mass: 88.906, neutrons: 50, shells: [2, 8, 18, 9, 2],
      config: "[Kr] 4d¹ 5s²", group: 3, period: 5, block: "d", category: "transition",
      fact: "Названий на честь шведського села Іттербю, як і ще три елементи. Входить до складу кристалів лазерів." },
    { z: 40, symbol: "Zr", name: "Цирконій", mass: 91.222, neutrons: 50, shells: [2, 8, 18, 10, 2],
      config: "[Kr] 4d² 5s²", group: 4, period: 5, block: "d", category: "transition",
      fact: "Майже не поглинає нейтронів, тому з його сплавів роблять оболонки ядерного палива." },
    { z: 41, symbol: "Nb", name: "Ніобій", mass: 92.906, neutrons: 52, shells: [2, 8, 18, 12, 1],
      config: "[Kr] 4d⁴ 5s¹", group: 5, period: 5, block: "d", category: "transition",
      fact: "Зі сплаву ніобію з титаном роблять надпровідні магніти томографів і прискорювачів." },
    { z: 42, symbol: "Mo", name: "Молібден", mass: 95.95, neutrons: 56, shells: [2, 8, 18, 13, 1],
      config: "[Kr] 4d⁵ 5s¹", group: 6, period: 5, block: "d", category: "transition",
      fact: "ВИНЯТОК із правила заповнення: 4d⁵ 5s¹. Плавиться лише при 2623 °C і робить сталь жароміцною." },
    { z: 43, symbol: "Tc", name: "Технецій", mass: 97, neutrons: 54, shells: [2, 8, 18, 13, 2],
      config: "[Kr] 4d⁵ 5s²", group: 7, period: 5, block: "d", category: "transition",
      fact: "Перший елемент, добутий штучно (1937). Стабільних ізотопів не має; технецій-99m використовують у медичній діагностиці." },
    { z: 44, symbol: "Ru", name: "Рутеній", mass: 101.07, neutrons: 58, shells: [2, 8, 18, 15, 1],
      config: "[Kr] 4d⁷ 5s¹", group: 8, period: 5, block: "d", category: "transition",
      fact: "ВИНЯТОК із правила заповнення: 4d⁷ 5s¹. Відкритий 1844 року Карлом Клаусом; назва походить від латинської назви Русі." },
    { z: 45, symbol: "Rh", name: "Родій", mass: 102.91, neutrons: 58, shells: [2, 8, 18, 16, 1],
      config: "[Kr] 4d⁸ 5s¹", group: 9, period: 5, block: "d", category: "transition",
      fact: "ВИНЯТОК із правила заповнення: 4d⁸ 5s¹. Очищує вихлопні гази в автомобільних каталізаторах." },
    { z: 46, symbol: "Pd", name: "Паладій", mass: 106.42, neutrons: 60, shells: [2, 8, 18, 18],
      config: "[Kr] 4d¹⁰", group: 10, period: 5, block: "d", category: "transition",
      fact: "ВИНЯТОК із правила заповнення: 4d¹⁰, п'ята оболонка порожня. Вбирає водень у сотні разів більше за власний об'єм." },
    { z: 47, symbol: "Ag", name: "Аргентум", mass: 107.87, neutrons: 60, shells: [2, 8, 18, 18, 1],
      config: "[Kr] 4d¹⁰ 5s¹", group: 11, period: 5, block: "d", category: "transition",
      fact: "ВИНЯТОК із правила заповнення: 4d¹⁰ 5s¹. Срібло — найкращий провідник електрики й тепла серед металів." },
    { z: 48, symbol: "Cd", name: "Кадмій", mass: 112.41, neutrons: 66, shells: [2, 8, 18, 18, 2],
      config: "[Kr] 4d¹⁰ 5s²", group: 12, period: 5, block: "d", category: "transition",
      fact: "Отруйний метал; його сполуки були жовтими й червоними фарбами художників." },
    { z: 49, symbol: "In", name: "Індій", mass: 114.82, neutrons: 66, shells: [2, 8, 18, 18, 3],
      config: "[Kr] 4d¹⁰ 5s² 5p¹", group: 13, period: 5, block: "p", category: "postTransition",
      fact: "Настільки м'який, що його ріже ніж. Прозорий оксид індію й стануму проводить струм у сенсорних екранах." },
    { z: 50, symbol: "Sn", name: "Станум", mass: 118.71, neutrons: 70, shells: [2, 8, 18, 18, 4],
      config: "[Kr] 4d¹⁰ 5s² 5p²", group: 14, period: 5, block: "p", category: "postTransition",
      fact: "Має найбільше стабільних ізотопів серед усіх елементів — десять. Олово — основа бронзи й припою." },
    { z: 51, symbol: "Sb", name: "Стибій", mass: 121.76, neutrons: 70, shells: [2, 8, 18, 18, 5],
      config: "[Kr] 4d¹⁰ 5s² 5p³", group: 15, period: 5, block: "p", category: "metalloid",
      fact: "Сполуки стибію додають до пластмас, щоб вони гірше горіли." },
    { z: 52, symbol: "Te", name: "Телур", mass: 127.6, neutrons: 78, shells: [2, 8, 18, 18, 6],
      config: "[Kr] 4d¹⁰ 5s² 5p⁴", group: 16, period: 5, block: "p", category: "metalloid",
      fact: "Має більшу атомну масу, ніж наступний за ним Йод, — таблицю впорядковує заряд ядра, а не маса." },
    { z: 53, symbol: "I", name: "Йод", mass: 126.9, neutrons: 74, shells: [2, 8, 18, 18, 7],
      config: "[Kr] 4d¹⁰ 5s² 5p⁵", group: 17, period: 5, block: "p", category: "halogen",
      fact: "При нагріванні утворює фіолетову пару. Потрібний щитоподібній залозі для гормонів." },
    { z: 54, symbol: "Xe", name: "Ксенон", mass: 131.29, neutrons: 78, shells: [2, 8, 18, 18, 8],
      config: "[Kr] 4d¹⁰ 5s² 5p⁶", group: 18, period: 5, block: "p", category: "noble",
      fact: "Перший благородний газ, для якого добули сполуку (1962). Служить робочим тілом іонних двигунів." },
    { z: 55, symbol: "Cs", name: "Цезій", mass: 132.91, neutrons: 78, shells: [2, 8, 18, 18, 8, 1],
      config: "[Xe] 6s¹", group: 1, period: 6, block: "s", category: "alkali",
      fact: "Секунду означено через випромінювання атома Цезію-133: 9 192 631 770 періодів." },
    { z: 56, symbol: "Ba", name: "Барій", mass: 137.33, neutrons: 82, shells: [2, 8, 18, 18, 8, 2],
      config: "[Xe] 6s²", group: 2, period: 6, block: "s", category: "alkaline",
      fact: "Сульфат барію не розчиняється і не пропускає рентгенівських променів, тому його дають при обстеженні шлунка." },
    { z: 57, symbol: "La", name: "Лантан", mass: 138.91, neutrons: 82, shells: [2, 8, 18, 18, 9, 2],
      config: "[Xe] 5d¹ 6s²", group: 3, period: 6, block: "f", category: "lanthanide",
      fact: "За ним названо весь ряд лантаноїдів. Входить до складу оптичного скла й акумуляторів." },
    { z: 58, symbol: "Ce", name: "Церій", mass: 140.12, neutrons: 82, shells: [2, 8, 18, 19, 9, 2],
      config: "[Xe] 4f¹ 5d¹ 6s²", group: 3, period: 6, block: "f", category: "lanthanide",
      fact: "Найпоширеніший із лантаноїдів. Сплав церію із залізом дає іскру в запальничках." },
    { z: 59, symbol: "Pr", name: "Празеодим", mass: 140.91, neutrons: 82, shells: [2, 8, 18, 21, 8, 2],
      config: "[Xe] 4f³ 6s²", group: 3, period: 6, block: "f", category: "lanthanide",
      fact: "Назва означає «зелений близнюк»: його солі зелені. Жовто-зелене скло з ним захищає очі склодувів." },
    { z: 60, symbol: "Nd", name: "Неодим", mass: 144.24, neutrons: 82, shells: [2, 8, 18, 22, 8, 2],
      config: "[Xe] 4f⁴ 6s²", group: 3, period: 6, block: "f", category: "lanthanide",
      fact: "Магніти з неодиму, заліза й бору — найсильніші з постійних магнітів, що випускають масово." },
    { z: 61, symbol: "Pm", name: "Прометій", mass: 145, neutrons: 84, shells: [2, 8, 18, 23, 8, 2],
      config: "[Xe] 4f⁵ 6s²", group: 3, period: 6, block: "f", category: "lanthanide",
      fact: "Єдиний лантаноїд без стабільних ізотопів. Його атомними батарейками живили прилади космічних апаратів." },
    { z: 62, symbol: "Sm", name: "Самарій", mass: 150.36, neutrons: 90, shells: [2, 8, 18, 24, 8, 2],
      config: "[Xe] 4f⁶ 6s²", group: 3, period: 6, block: "f", category: "lanthanide",
      fact: "Магніти із самарію та кобальту зберігають силу при високій температурі." },
    { z: 63, symbol: "Eu", name: "Європій", mass: 151.96, neutrons: 90, shells: [2, 8, 18, 25, 8, 2],
      config: "[Xe] 4f⁷ 6s²", group: 3, period: 6, block: "f", category: "lanthanide",
      fact: "Його сполуки світяться червоним у люмінофорах і захищають банкноти євро від підробки." },
    { z: 64, symbol: "Gd", name: "Гадоліній", mass: 157.25, neutrons: 94, shells: [2, 8, 18, 25, 9, 2],
      config: "[Xe] 4f⁷ 5d¹ 6s²", group: 3, period: 6, block: "f", category: "lanthanide",
      fact: "Феромагнітний поблизу кімнатної температури. Його сполуки підвищують контраст знімків МРТ." },
    { z: 65, symbol: "Tb", name: "Тербій", mass: 158.93, neutrons: 94, shells: [2, 8, 18, 27, 8, 2],
      config: "[Xe] 4f⁹ 6s²", group: 3, period: 6, block: "f", category: "lanthanide",
      fact: "Один із чотирьох елементів, названих на честь села Іттербю. Дає зелене світло в люмінофорах." },
    { z: 66, symbol: "Dy", name: "Диспрозій", mass: 162.5, neutrons: 98, shells: [2, 8, 18, 28, 8, 2],
      config: "[Xe] 4f¹⁰ 6s²", group: 3, period: 6, block: "f", category: "lanthanide",
      fact: "Назва означає «важкодоступний». Додається до магнітів, щоб вони не слабшали від нагрівання." },
    { z: 67, symbol: "Ho", name: "Гольмій", mass: 164.93, neutrons: 98, shells: [2, 8, 18, 29, 8, 2],
      config: "[Xe] 4f¹¹ 6s²", group: 3, period: 6, block: "f", category: "lanthanide",
      fact: "Має один із найбільших магнітних моментів серед атомів. Названий на честь Стокгольма." },
    { z: 68, symbol: "Er", name: "Ербій", mass: 167.26, neutrons: 98, shells: [2, 8, 18, 30, 8, 2],
      config: "[Xe] 4f¹² 6s²", group: 3, period: 6, block: "f", category: "lanthanide",
      fact: "Підсилює світлові сигнали в оптоволокні, тому на ньому тримається інтернет на великих відстанях." },
    { z: 69, symbol: "Tm", name: "Тулій", mass: 168.93, neutrons: 100, shells: [2, 8, 18, 31, 8, 2],
      config: "[Xe] 4f¹³ 6s²", group: 3, period: 6, block: "f", category: "lanthanide",
      fact: "Найрідкісніший зі стабільних лантаноїдів. Використовується в лазерах для хірургії." },
    { z: 70, symbol: "Yb", name: "Ітербій", mass: 173.05, neutrons: 104, shells: [2, 8, 18, 32, 8, 2],
      config: "[Xe] 4f¹⁴ 6s²", group: 3, period: 6, block: "f", category: "lanthanide",
      fact: "Оптичні годинники на атомах ітербію належать до найточніших у світі." },
    { z: 71, symbol: "Lu", name: "Лютецій", mass: 174.97, neutrons: 104, shells: [2, 8, 18, 32, 9, 2],
      config: "[Xe] 4f¹⁴ 5d¹ 6s²", group: 3, period: 6, block: "d", category: "lanthanide",
      fact: "Названий на честь Лютеції — давньої назви Парижа. Завершує ряд лантаноїдів." },
    { z: 72, symbol: "Hf", name: "Гафній", mass: 178.49, neutrons: 108, shells: [2, 8, 18, 32, 10, 2],
      config: "[Xe] 4f¹⁴ 5d² 6s²", group: 4, period: 6, block: "d", category: "transition",
      fact: "Відкритий 1923 року в Копенгагені та названий на його честь. Добре поглинає нейтрони в стрижнях реакторів." },
    { z: 73, symbol: "Ta", name: "Тантал", mass: 180.95, neutrons: 108, shells: [2, 8, 18, 32, 11, 2],
      config: "[Xe] 4f¹⁴ 5d³ 6s²", group: 5, period: 6, block: "d", category: "transition",
      fact: "Не реагує з рідинами тіла, тому з нього роблять імпланти, а також мініатюрні конденсатори." },
    { z: 74, symbol: "W", name: "Вольфрам", mass: 183.84, neutrons: 110, shells: [2, 8, 18, 32, 12, 2],
      config: "[Xe] 4f¹⁴ 5d⁴ 6s²", group: 6, period: 6, block: "d", category: "transition",
      fact: "Найтугоплавкіший метал: 3422 °C. З нього робили нитки ламп розжарювання." },
    { z: 75, symbol: "Re", name: "Реній", mass: 186.21, neutrons: 112, shells: [2, 8, 18, 32, 13, 2],
      config: "[Xe] 4f¹⁴ 5d⁵ 6s²", group: 7, period: 6, block: "d", category: "transition",
      fact: "Останній відкритий елемент зі стабільним ізотопом (1925). Зміцнює лопатки реактивних двигунів." },
    { z: 76, symbol: "Os", name: "Осмій", mass: 190.23, neutrons: 116, shells: [2, 8, 18, 32, 14, 2],
      config: "[Xe] 4f¹⁴ 5d⁶ 6s²", group: 8, period: 6, block: "d", category: "transition",
      fact: "Найгустіша речовина за звичайних умов: 22,6 г на кубічний сантиметр." },
    { z: 77, symbol: "Ir", name: "Іридій", mass: 192.22, neutrons: 116, shells: [2, 8, 18, 32, 15, 2],
      config: "[Xe] 4f¹⁴ 5d⁷ 6s²", group: 9, period: 6, block: "d", category: "transition",
      fact: "Шар глини з надлишком іридію по всій Землі — слід астероїда, що впав 66 млн років тому." },
    { z: 78, symbol: "Pt", name: "Платина", mass: 195.08, neutrons: 117, shells: [2, 8, 18, 32, 17, 1],
      config: "[Xe] 4f¹⁴ 5d⁹ 6s¹", group: 10, period: 6, block: "d", category: "transition",
      fact: "ВИНЯТОК із правила заповнення: 5d⁹ 6s¹. Каталізатор багатьох реакцій; майже не окиснюється." },
    { z: 79, symbol: "Au", name: "Аурум", mass: 196.97, neutrons: 118, shells: [2, 8, 18, 32, 18, 1],
      config: "[Xe] 4f¹⁴ 5d¹⁰ 6s¹", group: 11, period: 6, block: "d", category: "transition",
      fact: "ВИНЯТОК із правила заповнення: 5d¹⁰ 6s¹. Один грам золота можна розплющити в лист площею близько квадратного метра." },
    { z: 80, symbol: "Hg", name: "Меркурій", mass: 200.59, neutrons: 122, shells: [2, 8, 18, 32, 18, 2],
      config: "[Xe] 4f¹⁴ 5d¹⁰ 6s²", group: 12, period: 6, block: "d", category: "transition",
      fact: "Єдиний метал, рідкий за кімнатної температури: ртуть твердне при −39 °C. Її пара отруйна." },
    { z: 81, symbol: "Tl", name: "Талій", mass: 204.38, neutrons: 124, shells: [2, 8, 18, 32, 18, 3],
      config: "[Xe] 4f¹⁴ 5d¹⁰ 6s² 6p¹", group: 13, period: 6, block: "p", category: "postTransition",
      fact: "Назва означає «зелена гілка» — за зеленою лінією в спектрі. Дуже отруйний." },
    { z: 82, symbol: "Pb", name: "Плюмбум", mass: 207.2, neutrons: 126, shells: [2, 8, 18, 32, 18, 4],
      config: "[Xe] 4f¹⁴ 5d¹⁰ 6s² 6p²", group: 14, period: 6, block: "p", category: "postTransition",
      fact: "Найважчий елемент зі стабільними ізотопами. Свинець захищає від рентгенівських променів." },
    { z: 83, symbol: "Bi", name: "Бісмут", mass: 208.98, neutrons: 126, shells: [2, 8, 18, 32, 18, 5],
      config: "[Xe] 4f¹⁴ 5d¹⁰ 6s² 6p³", group: 15, period: 6, block: "p", category: "postTransition",
      fact: "Довго вважався стабільним, але розпадається з періодом піврозпаду близько 2·10¹⁹ років." },
    { z: 84, symbol: "Po", name: "Полоній", mass: 209, neutrons: 125, shells: [2, 8, 18, 32, 18, 6],
      config: "[Xe] 4f¹⁴ 5d¹⁰ 6s² 6p⁴", group: 16, period: 6, block: "p", category: "metalloid",
      fact: "Відкритий Марією та П'єром Кюрі 1898 року й названий на честь Польщі." },
    { z: 85, symbol: "At", name: "Астат", mass: 210, neutrons: 125, shells: [2, 8, 18, 32, 18, 7],
      config: "[Xe] 4f¹⁴ 5d¹⁰ 6s² 6p⁵", group: 17, period: 6, block: "p", category: "halogen",
      fact: "Найрідкісніший природний елемент: у всій земній корі його менше ніж кілька десятків грамів." },
    { z: 86, symbol: "Rn", name: "Радон", mass: 222, neutrons: 136, shells: [2, 8, 18, 32, 18, 8],
      config: "[Xe] 4f¹⁴ 5d¹⁰ 6s² 6p⁶", group: 18, period: 6, block: "p", category: "noble",
      fact: "Радіоактивний газ, що просочується з ґрунту й може накопичуватися в підвалах." },
    { z: 87, symbol: "Fr", name: "Францій", mass: 223, neutrons: 136, shells: [2, 8, 18, 32, 18, 8, 1],
      config: "[Rn] 7s¹", group: 1, period: 7, block: "s", category: "alkali",
      fact: "Останній елемент, відкритий у природі (1939). Найдовговічніший ізотоп живе 22 хвилини." },
    { z: 88, symbol: "Ra", name: "Радій", mass: 226, neutrons: 138, shells: [2, 8, 18, 32, 18, 8, 2],
      config: "[Rn] 7s²", group: 2, period: 7, block: "s", category: "alkaline",
      fact: "Марія Кюрі виділила його з тонн уранової руди. Колись ним фарбували стрілки годинників, що світяться." },
    { z: 89, symbol: "Ac", name: "Актиній", mass: 227, neutrons: 138, shells: [2, 8, 18, 32, 18, 9, 2],
      config: "[Rn] 6d¹ 7s²", group: 3, period: 7, block: "f", category: "actinide",
      fact: "За ним названо ряд актиноїдів. Світиться в темряві блакитним через сильну радіоактивність." },
    { z: 90, symbol: "Th", name: "Торій", mass: 232.04, neutrons: 142, shells: [2, 8, 18, 32, 18, 10, 2],
      config: "[Rn] 6d² 7s²", group: 3, period: 7, block: "f", category: "actinide",
      fact: "Період піврозпаду торію-232 — 14 млрд років, як вік Всесвіту. Можливе паливо реакторів." },
    { z: 91, symbol: "Pa", name: "Протактиній", mass: 231.04, neutrons: 140, shells: [2, 8, 18, 32, 20, 9, 2],
      config: "[Rn] 5f² 6d¹ 7s²", group: 3, period: 7, block: "f", category: "actinide",
      fact: "Назва означає «попередник актинію»: розпадаючись, він перетворюється на Актиній." },
    { z: 92, symbol: "U", name: "Уран", mass: 238.03, neutrons: 146, shells: [2, 8, 18, 32, 21, 9, 2],
      config: "[Rn] 5f³ 6d¹ 7s²", group: 3, period: 7, block: "f", category: "actinide",
      fact: "Останній елемент, що трапляється в природі у великих кількостях. Поділ ядра урану-235 дає енергію реакторам." },
    { z: 93, symbol: "Np", name: "Нептуній", mass: 237, neutrons: 144, shells: [2, 8, 18, 32, 22, 9, 2],
      config: "[Rn] 5f⁴ 6d¹ 7s²", group: 3, period: 7, block: "f", category: "actinide",
      fact: "Перший трансурановий елемент (1940). Названий за планетою, наступною після Урана." },
    { z: 94, symbol: "Pu", name: "Плутоній", mass: 244, neutrons: 150, shells: [2, 8, 18, 32, 24, 8, 2],
      config: "[Rn] 5f⁶ 7s²", group: 3, period: 7, block: "f", category: "actinide",
      fact: "Плутоній-238 живить енергією космічні зонди «Вояджер» і марсохід Curiosity." },
    { z: 95, symbol: "Am", name: "Америцій", mass: 243, neutrons: 148, shells: [2, 8, 18, 32, 25, 8, 2],
      config: "[Rn] 5f⁷ 7s²", group: 3, period: 7, block: "f", category: "actinide",
      fact: "Єдиний синтетичний елемент, що є в побуті: мікрограми його працюють у датчиках диму." },
    { z: 96, symbol: "Cm", name: "Кюрій", mass: 247, neutrons: 151, shells: [2, 8, 18, 32, 25, 9, 2],
      config: "[Rn] 5f⁷ 6d¹ 7s²", group: 3, period: 7, block: "f", category: "actinide",
      fact: "Названий на честь Марії та П'єра Кюрі. Прилад з ним визначав склад порід на Марсі." },
    { z: 97, symbol: "Bk", name: "Берклій", mass: 247, neutrons: 150, shells: [2, 8, 18, 32, 27, 8, 2],
      config: "[Rn] 5f⁹ 7s²", group: 3, period: 7, block: "f", category: "actinide",
      fact: "Названий на честь міста Берклі в Каліфорнії, де його добули 1949 року." },
    { z: 98, symbol: "Cf", name: "Каліфорній", mass: 251, neutrons: 153, shells: [2, 8, 18, 32, 28, 8, 2],
      config: "[Rn] 5f¹⁰ 7s²", group: 3, period: 7, block: "f", category: "actinide",
      fact: "Каліфорній-252 сам випускає нейтрони, тому ним запускають реактори." },
    { z: 99, symbol: "Es", name: "Ейнштейній", mass: 252, neutrons: 153, shells: [2, 8, 18, 32, 29, 8, 2],
      config: "[Rn] 5f¹¹ 7s²", group: 3, period: 7, block: "f", category: "actinide",
      fact: "Виявлений у продуктах першого термоядерного вибуху 1952 року, названий на честь Альберта Ейнштейна." },
    { z: 100, symbol: "Fm", name: "Фермій", mass: 257, neutrons: 157, shells: [2, 8, 18, 32, 30, 8, 2],
      config: "[Rn] 5f¹² 7s²", group: 3, period: 7, block: "f", category: "actinide",
      fact: "Найважчий елемент, який можна добути опроміненням нейтронами. Названий на честь Енріко Фермі." },
    { z: 101, symbol: "Md", name: "Менделевій", mass: 258, neutrons: 157, shells: [2, 8, 18, 32, 31, 8, 2],
      config: "[Rn] 5f¹³ 7s²", group: 3, period: 7, block: "f", category: "actinide",
      fact: "Названий на честь Дмитра Менделєєва, автора періодичної системи. Перші досліди дали лише 17 атомів." },
    { z: 102, symbol: "No", name: "Нобелій", mass: 259, neutrons: 157, shells: [2, 8, 18, 32, 32, 8, 2],
      config: "[Rn] 5f¹⁴ 7s²", group: 3, period: 7, block: "f", category: "actinide",
      fact: "Названий на честь Альфреда Нобеля, засновника Нобелівської премії." },
    { z: 103, symbol: "Lr", name: "Лоуренсій", mass: 262, neutrons: 159, shells: [2, 8, 18, 32, 32, 8, 3],
      config: "[Rn] 5f¹⁴ 7s² 7p¹", group: 3, period: 7, block: "d", category: "actinide",
      fact: "ВИНЯТОК із правила заповнення: 7s² 7p¹ замість 6d¹ 7s². Завершує ряд актиноїдів." },
    { z: 104, symbol: "Rf", name: "Резерфордій", mass: 267, neutrons: 163, shells: [2, 8, 18, 32, 32, 10, 2],
      config: "[Rn] 5f¹⁴ 6d² 7s²", group: 4, period: 7, block: "d", category: "transition",
      fact: "Перший елемент після актиноїдів. Названий на честь Ернеста Резерфорда, який відкрив атомне ядро." },
    { z: 105, symbol: "Db", name: "Дубній", mass: 268, neutrons: 163, shells: [2, 8, 18, 32, 32, 11, 2],
      config: "[Rn] 5f¹⁴ 6d³ 7s²", group: 5, period: 7, block: "d", category: "transition",
      fact: "Названий на честь міста Дубна, де розташований інститут ядерних досліджень." },
    { z: 106, symbol: "Sg", name: "Сіборгій", mass: 269, neutrons: 163, shells: [2, 8, 18, 32, 32, 12, 2],
      config: "[Rn] 5f¹⁴ 6d⁴ 7s²", group: 6, period: 7, block: "d", category: "transition",
      fact: "Названий на честь Гленна Сіборга ще за його життя." },
    { z: 107, symbol: "Bh", name: "Борій", mass: 270, neutrons: 163, shells: [2, 8, 18, 32, 32, 13, 2],
      config: "[Rn] 5f¹⁴ 6d⁵ 7s²", group: 7, period: 7, block: "d", category: "transition",
      fact: "Названий на честь Нільса Бора, автора моделі атома з електронними оболонками." },
    { z: 108, symbol: "Hs", name: "Гасій", mass: 269, neutrons: 161, shells: [2, 8, 18, 32, 32, 14, 2],
      config: "[Rn] 5f¹⁴ 6d⁶ 7s²", group: 8, period: 7, block: "d", category: "transition",
      fact: "Названий на честь німецької землі Гессен, де його добули 1984 року." },
    { z: 109, symbol: "Mt", name: "Майтнерій", mass: 277, neutrons: 168, shells: [2, 8, 18, 32, 32, 15, 2],
      config: "[Rn] 5f¹⁴ 6d⁷ 7s²", group: 9, period: 7, block: "d", category: "transition",
      fact: "Названий на честь Лізи Майтнер, яка пояснила поділ ядра Урану." },
    { z: 110, symbol: "Ds", name: "Дармштадтій", mass: 281, neutrons: 171, shells: [2, 8, 18, 32, 32, 16, 2],
      config: "[Rn] 5f¹⁴ 6d⁸ 7s²", group: 10, period: 7, block: "d", category: "transition",
      fact: "Названий на честь міста Дармштадт, де його синтезували 1994 року." },
    { z: 111, symbol: "Rg", name: "Рентгеній", mass: 282, neutrons: 171, shells: [2, 8, 18, 32, 32, 17, 2],
      config: "[Rn] 5f¹⁴ 6d⁹ 7s²", group: 11, period: 7, block: "d", category: "transition",
      fact: "Названий на честь Вільгельма Рентгена, який відкрив рентгенівські промені." },
    { z: 112, symbol: "Cn", name: "Коперницій", mass: 285, neutrons: 173, shells: [2, 8, 18, 32, 32, 18, 2],
      config: "[Rn] 5f¹⁴ 6d¹⁰ 7s²", group: 12, period: 7, block: "d", category: "transition",
      fact: "Названий на честь Миколая Коперника. Розрахунки передбачають, що він надзвичайно леткий." },
    { z: 113, symbol: "Nh", name: "Ніхоній", mass: 286, neutrons: 173, shells: [2, 8, 18, 32, 32, 18, 3],
      config: "[Rn] 5f¹⁴ 6d¹⁰ 7s² 7p¹", group: 13, period: 7, block: "p", category: "postTransition",
      fact: "Перший елемент, відкритий в Азії; названий на честь Японії (Ніхон)." },
    { z: 114, symbol: "Fl", name: "Флеровій", mass: 290, neutrons: 176, shells: [2, 8, 18, 32, 32, 18, 4],
      config: "[Rn] 5f¹⁴ 6d¹⁰ 7s² 7p²", group: 14, period: 7, block: "p", category: "postTransition",
      fact: "Названий на честь лабораторії імені Георгія Фльорова, де його синтезували." },
    { z: 115, symbol: "Mc", name: "Московій", mass: 290, neutrons: 175, shells: [2, 8, 18, 32, 32, 18, 5],
      config: "[Rn] 5f¹⁴ 6d¹⁰ 7s² 7p³", group: 15, period: 7, block: "p", category: "postTransition",
      fact: "Визнаний 2015 року; його атоми розпадаються менш ніж за секунду." },
    { z: 116, symbol: "Lv", name: "Ліверморій", mass: 293, neutrons: 177, shells: [2, 8, 18, 32, 32, 18, 6],
      config: "[Rn] 5f¹⁴ 6d¹⁰ 7s² 7p⁴", group: 16, period: 7, block: "p", category: "postTransition",
      fact: "Названий на честь Ліверморської національної лабораторії в США." },
    { z: 117, symbol: "Ts", name: "Теннессин", mass: 294, neutrons: 177, shells: [2, 8, 18, 32, 32, 18, 7],
      config: "[Rn] 5f¹⁴ 6d¹⁰ 7s² 7p⁵", group: 17, period: 7, block: "p", category: "halogen",
      fact: "Найновіший за часом відкриття (2010). Названий на честь штату Теннессі." },
    { z: 118, symbol: "Og", name: "Оганесон", mass: 294, neutrons: 176, shells: [2, 8, 18, 32, 32, 18, 8],
      config: "[Rn] 5f¹⁴ 6d¹⁰ 7s² 7p⁶", group: 18, period: 7, block: "p", category: "noble",
      fact: "Останній елемент сьомого періоду. Відомо лише кілька атомів; названий на честь Юрія Оганесяна." },
];

/** Lookup by atomic number. `ELEMENTS` is dense and ordered, so this is an index. */
export function byZ(z: number): ElementInfo {
    return ELEMENTS[z - 1];
}

/**
 * Development guard: every record's shells must sum to its proton count.
 *
 * A typo here is invisible on screen — the diagram still draws — and wrong in
 * the readout, which is the worst combination. Called once from `awake`.
 */
export function validateShells(): string[] {
    const problems: string[] = [];
    for (const e of ELEMENTS) {
        const sum = e.shells.reduce((a, b) => a + b, 0);
        if (sum !== e.z) problems.push(`${e.symbol}: shells sum to ${sum}, z is ${e.z}`);
    }
    return problems;
}
