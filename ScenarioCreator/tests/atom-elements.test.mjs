// tests/atom-elements.test.mjs
//
// The data test for V3: the AtomStructure catalogue must hold all 118 elements,
// entries 1…36 must stay byte-identical to the base they came from (U-12), and
// entries 37…118 must equal the checked data embedded below.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { rootDir, loadAtomModule } from "./atom-helpers.mjs";

const ELEMENTS_PATH = path.join(rootDir, "Scenarios", "AtomStructure", "scripts", "data", "elements.ts");

/**
 * sha256 of the text of entries 1…36 of `elements.ts` on the V3 base, with
 * `\r\n` folded to `\n`. Pinned here so U-12 cannot drift by accident.
 */
const BASE_SHA_ENTRIES_1_36 = "7d32052db8263310db6622a48113a5fbcd8f1da596057d48831f18248fcd4031";

/** A verbatim copy of `code-foundations/V3/elements-37-118.json`, embedded here so
 *  the test never reaches outside this repository. The fields are the data
 *  file's, in its order; `nameUk` is the file's name for `name`. */
const PREPARED = [
    { z: 37, symbol: "Rb", nameUk: "Рубідій", mass: 85.468, massIsIsotope: false, neutrons: 48, shells: [2, 8, 18, 8, 1], config: "[Kr] 5s¹", group: 1, period: 5, block: "s", category: "alkali", fact: "Назву дістав від червоних ліній у спектрі. Плавиться при 39 °C і займається на повітрі." },
    { z: 38, symbol: "Sr", nameUk: "Стронцій", mass: 87.62, massIsIsotope: false, neutrons: 50, shells: [2, 8, 18, 8, 2], config: "[Kr] 5s²", group: 2, period: 5, block: "s", category: "alkaline", fact: "Його солі забарвлюють феєрверки в яскраво-червоний колір." },
    { z: 39, symbol: "Y", nameUk: "Ітрій", mass: 88.906, massIsIsotope: false, neutrons: 50, shells: [2, 8, 18, 9, 2], config: "[Kr] 4d¹ 5s²", group: 3, period: 5, block: "d", category: "transition", fact: "Названий на честь шведського села Іттербю, як і ще три елементи. Входить до складу кристалів лазерів." },
    { z: 40, symbol: "Zr", nameUk: "Цирконій", mass: 91.222, massIsIsotope: false, neutrons: 50, shells: [2, 8, 18, 10, 2], config: "[Kr] 4d² 5s²", group: 4, period: 5, block: "d", category: "transition", fact: "Майже не поглинає нейтронів, тому з його сплавів роблять оболонки ядерного палива." },
    { z: 41, symbol: "Nb", nameUk: "Ніобій", mass: 92.906, massIsIsotope: false, neutrons: 52, shells: [2, 8, 18, 12, 1], config: "[Kr] 4d⁴ 5s¹", group: 5, period: 5, block: "d", category: "transition", fact: "Зі сплаву ніобію з титаном роблять надпровідні магніти томографів і прискорювачів." },
    { z: 42, symbol: "Mo", nameUk: "Молібден", mass: 95.95, massIsIsotope: false, neutrons: 56, shells: [2, 8, 18, 13, 1], config: "[Kr] 4d⁵ 5s¹", group: 6, period: 5, block: "d", category: "transition", fact: "ВИНЯТОК із правила заповнення: 4d⁵ 5s¹. Плавиться лише при 2623 °C і робить сталь жароміцною." },
    { z: 43, symbol: "Tc", nameUk: "Технецій", mass: 97, massIsIsotope: true, neutrons: 54, shells: [2, 8, 18, 13, 2], config: "[Kr] 4d⁵ 5s²", group: 7, period: 5, block: "d", category: "transition", fact: "Перший елемент, добутий штучно (1937). Стабільних ізотопів не має; технецій-99m використовують у медичній діагностиці." },
    { z: 44, symbol: "Ru", nameUk: "Рутеній", mass: 101.07, massIsIsotope: false, neutrons: 58, shells: [2, 8, 18, 15, 1], config: "[Kr] 4d⁷ 5s¹", group: 8, period: 5, block: "d", category: "transition", fact: "ВИНЯТОК із правила заповнення: 4d⁷ 5s¹. Відкритий 1844 року Карлом Клаусом; назва походить від латинської назви Русі." },
    { z: 45, symbol: "Rh", nameUk: "Родій", mass: 102.91, massIsIsotope: false, neutrons: 58, shells: [2, 8, 18, 16, 1], config: "[Kr] 4d⁸ 5s¹", group: 9, period: 5, block: "d", category: "transition", fact: "ВИНЯТОК із правила заповнення: 4d⁸ 5s¹. Очищує вихлопні гази в автомобільних каталізаторах." },
    { z: 46, symbol: "Pd", nameUk: "Паладій", mass: 106.42, massIsIsotope: false, neutrons: 60, shells: [2, 8, 18, 18], config: "[Kr] 4d¹⁰", group: 10, period: 5, block: "d", category: "transition", fact: "ВИНЯТОК із правила заповнення: 4d¹⁰, п'ята оболонка порожня. Вбирає водень у сотні разів більше за власний об'єм." },
    { z: 47, symbol: "Ag", nameUk: "Аргентум", mass: 107.87, massIsIsotope: false, neutrons: 60, shells: [2, 8, 18, 18, 1], config: "[Kr] 4d¹⁰ 5s¹", group: 11, period: 5, block: "d", category: "transition", fact: "ВИНЯТОК із правила заповнення: 4d¹⁰ 5s¹. Срібло — найкращий провідник електрики й тепла серед металів." },
    { z: 48, symbol: "Cd", nameUk: "Кадмій", mass: 112.41, massIsIsotope: false, neutrons: 66, shells: [2, 8, 18, 18, 2], config: "[Kr] 4d¹⁰ 5s²", group: 12, period: 5, block: "d", category: "transition", fact: "Отруйний метал; його сполуки були жовтими й червоними фарбами художників." },
    { z: 49, symbol: "In", nameUk: "Індій", mass: 114.82, massIsIsotope: false, neutrons: 66, shells: [2, 8, 18, 18, 3], config: "[Kr] 4d¹⁰ 5s² 5p¹", group: 13, period: 5, block: "p", category: "postTransition", fact: "Настільки м'який, що його ріже ніж. Прозорий оксид індію й стануму проводить струм у сенсорних екранах." },
    { z: 50, symbol: "Sn", nameUk: "Станум", mass: 118.71, massIsIsotope: false, neutrons: 70, shells: [2, 8, 18, 18, 4], config: "[Kr] 4d¹⁰ 5s² 5p²", group: 14, period: 5, block: "p", category: "postTransition", fact: "Має найбільше стабільних ізотопів серед усіх елементів — десять. Олово — основа бронзи й припою." },
    { z: 51, symbol: "Sb", nameUk: "Стибій", mass: 121.76, massIsIsotope: false, neutrons: 70, shells: [2, 8, 18, 18, 5], config: "[Kr] 4d¹⁰ 5s² 5p³", group: 15, period: 5, block: "p", category: "metalloid", fact: "Сполуки стибію додають до пластмас, щоб вони гірше горіли." },
    { z: 52, symbol: "Te", nameUk: "Телур", mass: 127.6, massIsIsotope: false, neutrons: 78, shells: [2, 8, 18, 18, 6], config: "[Kr] 4d¹⁰ 5s² 5p⁴", group: 16, period: 5, block: "p", category: "metalloid", fact: "Має більшу атомну масу, ніж наступний за ним Йод, — таблицю впорядковує заряд ядра, а не маса." },
    { z: 53, symbol: "I", nameUk: "Йод", mass: 126.9, massIsIsotope: false, neutrons: 74, shells: [2, 8, 18, 18, 7], config: "[Kr] 4d¹⁰ 5s² 5p⁵", group: 17, period: 5, block: "p", category: "halogen", fact: "При нагріванні утворює фіолетову пару. Потрібний щитоподібній залозі для гормонів." },
    { z: 54, symbol: "Xe", nameUk: "Ксенон", mass: 131.29, massIsIsotope: false, neutrons: 78, shells: [2, 8, 18, 18, 8], config: "[Kr] 4d¹⁰ 5s² 5p⁶", group: 18, period: 5, block: "p", category: "noble", fact: "Перший благородний газ, для якого добули сполуку (1962). Служить робочим тілом іонних двигунів." },
    { z: 55, symbol: "Cs", nameUk: "Цезій", mass: 132.91, massIsIsotope: false, neutrons: 78, shells: [2, 8, 18, 18, 8, 1], config: "[Xe] 6s¹", group: 1, period: 6, block: "s", category: "alkali", fact: "Секунду означено через випромінювання атома Цезію-133: 9 192 631 770 періодів." },
    { z: 56, symbol: "Ba", nameUk: "Барій", mass: 137.33, massIsIsotope: false, neutrons: 82, shells: [2, 8, 18, 18, 8, 2], config: "[Xe] 6s²", group: 2, period: 6, block: "s", category: "alkaline", fact: "Сульфат барію не розчиняється і не пропускає рентгенівських променів, тому його дають при обстеженні шлунка." },
    { z: 57, symbol: "La", nameUk: "Лантан", mass: 138.91, massIsIsotope: false, neutrons: 82, shells: [2, 8, 18, 18, 9, 2], config: "[Xe] 5d¹ 6s²", group: 3, period: 6, block: "f", category: "lanthanide", fact: "За ним названо весь ряд лантаноїдів. Входить до складу оптичного скла й акумуляторів." },
    { z: 58, symbol: "Ce", nameUk: "Церій", mass: 140.12, massIsIsotope: false, neutrons: 82, shells: [2, 8, 18, 19, 9, 2], config: "[Xe] 4f¹ 5d¹ 6s²", group: 3, period: 6, block: "f", category: "lanthanide", fact: "Найпоширеніший із лантаноїдів. Сплав церію із залізом дає іскру в запальничках." },
    { z: 59, symbol: "Pr", nameUk: "Празеодим", mass: 140.91, massIsIsotope: false, neutrons: 82, shells: [2, 8, 18, 21, 8, 2], config: "[Xe] 4f³ 6s²", group: 3, period: 6, block: "f", category: "lanthanide", fact: "Назва означає «зелений близнюк»: його солі зелені. Жовто-зелене скло з ним захищає очі склодувів." },
    { z: 60, symbol: "Nd", nameUk: "Неодим", mass: 144.24, massIsIsotope: false, neutrons: 82, shells: [2, 8, 18, 22, 8, 2], config: "[Xe] 4f⁴ 6s²", group: 3, period: 6, block: "f", category: "lanthanide", fact: "Магніти з неодиму, заліза й бору — найсильніші з постійних магнітів, що випускають масово." },
    { z: 61, symbol: "Pm", nameUk: "Прометій", mass: 145, massIsIsotope: true, neutrons: 84, shells: [2, 8, 18, 23, 8, 2], config: "[Xe] 4f⁵ 6s²", group: 3, period: 6, block: "f", category: "lanthanide", fact: "Єдиний лантаноїд без стабільних ізотопів. Його атомними батарейками живили прилади космічних апаратів." },
    { z: 62, symbol: "Sm", nameUk: "Самарій", mass: 150.36, massIsIsotope: false, neutrons: 90, shells: [2, 8, 18, 24, 8, 2], config: "[Xe] 4f⁶ 6s²", group: 3, period: 6, block: "f", category: "lanthanide", fact: "Магніти із самарію та кобальту зберігають силу при високій температурі." },
    { z: 63, symbol: "Eu", nameUk: "Європій", mass: 151.96, massIsIsotope: false, neutrons: 90, shells: [2, 8, 18, 25, 8, 2], config: "[Xe] 4f⁷ 6s²", group: 3, period: 6, block: "f", category: "lanthanide", fact: "Його сполуки світяться червоним у люмінофорах і захищають банкноти євро від підробки." },
    { z: 64, symbol: "Gd", nameUk: "Гадоліній", mass: 157.25, massIsIsotope: false, neutrons: 94, shells: [2, 8, 18, 25, 9, 2], config: "[Xe] 4f⁷ 5d¹ 6s²", group: 3, period: 6, block: "f", category: "lanthanide", fact: "Феромагнітний поблизу кімнатної температури. Його сполуки підвищують контраст знімків МРТ." },
    { z: 65, symbol: "Tb", nameUk: "Тербій", mass: 158.93, massIsIsotope: false, neutrons: 94, shells: [2, 8, 18, 27, 8, 2], config: "[Xe] 4f⁹ 6s²", group: 3, period: 6, block: "f", category: "lanthanide", fact: "Один із чотирьох елементів, названих на честь села Іттербю. Дає зелене світло в люмінофорах." },
    { z: 66, symbol: "Dy", nameUk: "Диспрозій", mass: 162.5, massIsIsotope: false, neutrons: 98, shells: [2, 8, 18, 28, 8, 2], config: "[Xe] 4f¹⁰ 6s²", group: 3, period: 6, block: "f", category: "lanthanide", fact: "Назва означає «важкодоступний». Додається до магнітів, щоб вони не слабшали від нагрівання." },
    { z: 67, symbol: "Ho", nameUk: "Гольмій", mass: 164.93, massIsIsotope: false, neutrons: 98, shells: [2, 8, 18, 29, 8, 2], config: "[Xe] 4f¹¹ 6s²", group: 3, period: 6, block: "f", category: "lanthanide", fact: "Має один із найбільших магнітних моментів серед атомів. Названий на честь Стокгольма." },
    { z: 68, symbol: "Er", nameUk: "Ербій", mass: 167.26, massIsIsotope: false, neutrons: 98, shells: [2, 8, 18, 30, 8, 2], config: "[Xe] 4f¹² 6s²", group: 3, period: 6, block: "f", category: "lanthanide", fact: "Підсилює світлові сигнали в оптоволокні, тому на ньому тримається інтернет на великих відстанях." },
    { z: 69, symbol: "Tm", nameUk: "Тулій", mass: 168.93, massIsIsotope: false, neutrons: 100, shells: [2, 8, 18, 31, 8, 2], config: "[Xe] 4f¹³ 6s²", group: 3, period: 6, block: "f", category: "lanthanide", fact: "Найрідкісніший зі стабільних лантаноїдів. Використовується в лазерах для хірургії." },
    { z: 70, symbol: "Yb", nameUk: "Ітербій", mass: 173.05, massIsIsotope: false, neutrons: 104, shells: [2, 8, 18, 32, 8, 2], config: "[Xe] 4f¹⁴ 6s²", group: 3, period: 6, block: "f", category: "lanthanide", fact: "Оптичні годинники на атомах ітербію належать до найточніших у світі." },
    { z: 71, symbol: "Lu", nameUk: "Лютецій", mass: 174.97, massIsIsotope: false, neutrons: 104, shells: [2, 8, 18, 32, 9, 2], config: "[Xe] 4f¹⁴ 5d¹ 6s²", group: 3, period: 6, block: "d", category: "lanthanide", fact: "Названий на честь Лютеції — давньої назви Парижа. Завершує ряд лантаноїдів." },
    { z: 72, symbol: "Hf", nameUk: "Гафній", mass: 178.49, massIsIsotope: false, neutrons: 108, shells: [2, 8, 18, 32, 10, 2], config: "[Xe] 4f¹⁴ 5d² 6s²", group: 4, period: 6, block: "d", category: "transition", fact: "Відкритий 1923 року в Копенгагені та названий на його честь. Добре поглинає нейтрони в стрижнях реакторів." },
    { z: 73, symbol: "Ta", nameUk: "Тантал", mass: 180.95, massIsIsotope: false, neutrons: 108, shells: [2, 8, 18, 32, 11, 2], config: "[Xe] 4f¹⁴ 5d³ 6s²", group: 5, period: 6, block: "d", category: "transition", fact: "Не реагує з рідинами тіла, тому з нього роблять імпланти, а також мініатюрні конденсатори." },
    { z: 74, symbol: "W", nameUk: "Вольфрам", mass: 183.84, massIsIsotope: false, neutrons: 110, shells: [2, 8, 18, 32, 12, 2], config: "[Xe] 4f¹⁴ 5d⁴ 6s²", group: 6, period: 6, block: "d", category: "transition", fact: "Найтугоплавкіший метал: 3422 °C. З нього робили нитки ламп розжарювання." },
    { z: 75, symbol: "Re", nameUk: "Реній", mass: 186.21, massIsIsotope: false, neutrons: 112, shells: [2, 8, 18, 32, 13, 2], config: "[Xe] 4f¹⁴ 5d⁵ 6s²", group: 7, period: 6, block: "d", category: "transition", fact: "Останній відкритий елемент зі стабільним ізотопом (1925). Зміцнює лопатки реактивних двигунів." },
    { z: 76, symbol: "Os", nameUk: "Осмій", mass: 190.23, massIsIsotope: false, neutrons: 116, shells: [2, 8, 18, 32, 14, 2], config: "[Xe] 4f¹⁴ 5d⁶ 6s²", group: 8, period: 6, block: "d", category: "transition", fact: "Найгустіша речовина за звичайних умов: 22,6 г на кубічний сантиметр." },
    { z: 77, symbol: "Ir", nameUk: "Іридій", mass: 192.22, massIsIsotope: false, neutrons: 116, shells: [2, 8, 18, 32, 15, 2], config: "[Xe] 4f¹⁴ 5d⁷ 6s²", group: 9, period: 6, block: "d", category: "transition", fact: "Шар глини з надлишком іридію по всій Землі — слід астероїда, що впав 66 млн років тому." },
    { z: 78, symbol: "Pt", nameUk: "Платина", mass: 195.08, massIsIsotope: false, neutrons: 117, shells: [2, 8, 18, 32, 17, 1], config: "[Xe] 4f¹⁴ 5d⁹ 6s¹", group: 10, period: 6, block: "d", category: "transition", fact: "ВИНЯТОК із правила заповнення: 5d⁹ 6s¹. Каталізатор багатьох реакцій; майже не окиснюється." },
    { z: 79, symbol: "Au", nameUk: "Аурум", mass: 196.97, massIsIsotope: false, neutrons: 118, shells: [2, 8, 18, 32, 18, 1], config: "[Xe] 4f¹⁴ 5d¹⁰ 6s¹", group: 11, period: 6, block: "d", category: "transition", fact: "ВИНЯТОК із правила заповнення: 5d¹⁰ 6s¹. Один грам золота можна розплющити в лист площею близько квадратного метра." },
    { z: 80, symbol: "Hg", nameUk: "Меркурій", mass: 200.59, massIsIsotope: false, neutrons: 122, shells: [2, 8, 18, 32, 18, 2], config: "[Xe] 4f¹⁴ 5d¹⁰ 6s²", group: 12, period: 6, block: "d", category: "transition", fact: "Єдиний метал, рідкий за кімнатної температури: ртуть твердне при −39 °C. Її пара отруйна." },
    { z: 81, symbol: "Tl", nameUk: "Талій", mass: 204.38, massIsIsotope: false, neutrons: 124, shells: [2, 8, 18, 32, 18, 3], config: "[Xe] 4f¹⁴ 5d¹⁰ 6s² 6p¹", group: 13, period: 6, block: "p", category: "postTransition", fact: "Назва означає «зелена гілка» — за зеленою лінією в спектрі. Дуже отруйний." },
    { z: 82, symbol: "Pb", nameUk: "Плюмбум", mass: 207.2, massIsIsotope: false, neutrons: 126, shells: [2, 8, 18, 32, 18, 4], config: "[Xe] 4f¹⁴ 5d¹⁰ 6s² 6p²", group: 14, period: 6, block: "p", category: "postTransition", fact: "Найважчий елемент зі стабільними ізотопами. Свинець захищає від рентгенівських променів." },
    { z: 83, symbol: "Bi", nameUk: "Бісмут", mass: 208.98, massIsIsotope: false, neutrons: 126, shells: [2, 8, 18, 32, 18, 5], config: "[Xe] 4f¹⁴ 5d¹⁰ 6s² 6p³", group: 15, period: 6, block: "p", category: "postTransition", fact: "Довго вважався стабільним, але розпадається з періодом піврозпаду близько 2·10¹⁹ років." },
    { z: 84, symbol: "Po", nameUk: "Полоній", mass: 209, massIsIsotope: true, neutrons: 125, shells: [2, 8, 18, 32, 18, 6], config: "[Xe] 4f¹⁴ 5d¹⁰ 6s² 6p⁴", group: 16, period: 6, block: "p", category: "metalloid", fact: "Відкритий Марією та П'єром Кюрі 1898 року й названий на честь Польщі." },
    { z: 85, symbol: "At", nameUk: "Астат", mass: 210, massIsIsotope: true, neutrons: 125, shells: [2, 8, 18, 32, 18, 7], config: "[Xe] 4f¹⁴ 5d¹⁰ 6s² 6p⁵", group: 17, period: 6, block: "p", category: "halogen", fact: "Найрідкісніший природний елемент: у всій земній корі його менше ніж кілька десятків грамів." },
    { z: 86, symbol: "Rn", nameUk: "Радон", mass: 222, massIsIsotope: true, neutrons: 136, shells: [2, 8, 18, 32, 18, 8], config: "[Xe] 4f¹⁴ 5d¹⁰ 6s² 6p⁶", group: 18, period: 6, block: "p", category: "noble", fact: "Радіоактивний газ, що просочується з ґрунту й може накопичуватися в підвалах." },
    { z: 87, symbol: "Fr", nameUk: "Францій", mass: 223, massIsIsotope: true, neutrons: 136, shells: [2, 8, 18, 32, 18, 8, 1], config: "[Rn] 7s¹", group: 1, period: 7, block: "s", category: "alkali", fact: "Останній елемент, відкритий у природі (1939). Найдовговічніший ізотоп живе 22 хвилини." },
    { z: 88, symbol: "Ra", nameUk: "Радій", mass: 226, massIsIsotope: true, neutrons: 138, shells: [2, 8, 18, 32, 18, 8, 2], config: "[Rn] 7s²", group: 2, period: 7, block: "s", category: "alkaline", fact: "Марія Кюрі виділила його з тонн уранової руди. Колись ним фарбували стрілки годинників, що світяться." },
    { z: 89, symbol: "Ac", nameUk: "Актиній", mass: 227, massIsIsotope: true, neutrons: 138, shells: [2, 8, 18, 32, 18, 9, 2], config: "[Rn] 6d¹ 7s²", group: 3, period: 7, block: "f", category: "actinide", fact: "За ним названо ряд актиноїдів. Світиться в темряві блакитним через сильну радіоактивність." },
    { z: 90, symbol: "Th", nameUk: "Торій", mass: 232.04, massIsIsotope: false, neutrons: 142, shells: [2, 8, 18, 32, 18, 10, 2], config: "[Rn] 6d² 7s²", group: 3, period: 7, block: "f", category: "actinide", fact: "Період піврозпаду торію-232 — 14 млрд років, як вік Всесвіту. Можливе паливо реакторів." },
    { z: 91, symbol: "Pa", nameUk: "Протактиній", mass: 231.04, massIsIsotope: false, neutrons: 140, shells: [2, 8, 18, 32, 20, 9, 2], config: "[Rn] 5f² 6d¹ 7s²", group: 3, period: 7, block: "f", category: "actinide", fact: "Назва означає «попередник актинію»: розпадаючись, він перетворюється на Актиній." },
    { z: 92, symbol: "U", nameUk: "Уран", mass: 238.03, massIsIsotope: false, neutrons: 146, shells: [2, 8, 18, 32, 21, 9, 2], config: "[Rn] 5f³ 6d¹ 7s²", group: 3, period: 7, block: "f", category: "actinide", fact: "Останній елемент, що трапляється в природі у великих кількостях. Поділ ядра урану-235 дає енергію реакторам." },
    { z: 93, symbol: "Np", nameUk: "Нептуній", mass: 237, massIsIsotope: true, neutrons: 144, shells: [2, 8, 18, 32, 22, 9, 2], config: "[Rn] 5f⁴ 6d¹ 7s²", group: 3, period: 7, block: "f", category: "actinide", fact: "Перший трансурановий елемент (1940). Названий за планетою, наступною після Урана." },
    { z: 94, symbol: "Pu", nameUk: "Плутоній", mass: 244, massIsIsotope: true, neutrons: 150, shells: [2, 8, 18, 32, 24, 8, 2], config: "[Rn] 5f⁶ 7s²", group: 3, period: 7, block: "f", category: "actinide", fact: "Плутоній-238 живить енергією космічні зонди «Вояджер» і марсохід Curiosity." },
    { z: 95, symbol: "Am", nameUk: "Америцій", mass: 243, massIsIsotope: true, neutrons: 148, shells: [2, 8, 18, 32, 25, 8, 2], config: "[Rn] 5f⁷ 7s²", group: 3, period: 7, block: "f", category: "actinide", fact: "Єдиний синтетичний елемент, що є в побуті: мікрограми його працюють у датчиках диму." },
    { z: 96, symbol: "Cm", nameUk: "Кюрій", mass: 247, massIsIsotope: true, neutrons: 151, shells: [2, 8, 18, 32, 25, 9, 2], config: "[Rn] 5f⁷ 6d¹ 7s²", group: 3, period: 7, block: "f", category: "actinide", fact: "Названий на честь Марії та П'єра Кюрі. Прилад з ним визначав склад порід на Марсі." },
    { z: 97, symbol: "Bk", nameUk: "Берклій", mass: 247, massIsIsotope: true, neutrons: 150, shells: [2, 8, 18, 32, 27, 8, 2], config: "[Rn] 5f⁹ 7s²", group: 3, period: 7, block: "f", category: "actinide", fact: "Названий на честь міста Берклі в Каліфорнії, де його добули 1949 року." },
    { z: 98, symbol: "Cf", nameUk: "Каліфорній", mass: 251, massIsIsotope: true, neutrons: 153, shells: [2, 8, 18, 32, 28, 8, 2], config: "[Rn] 5f¹⁰ 7s²", group: 3, period: 7, block: "f", category: "actinide", fact: "Каліфорній-252 сам випускає нейтрони, тому ним запускають реактори." },
    { z: 99, symbol: "Es", nameUk: "Ейнштейній", mass: 252, massIsIsotope: true, neutrons: 153, shells: [2, 8, 18, 32, 29, 8, 2], config: "[Rn] 5f¹¹ 7s²", group: 3, period: 7, block: "f", category: "actinide", fact: "Виявлений у продуктах першого термоядерного вибуху 1952 року, названий на честь Альберта Ейнштейна." },
    { z: 100, symbol: "Fm", nameUk: "Фермій", mass: 257, massIsIsotope: true, neutrons: 157, shells: [2, 8, 18, 32, 30, 8, 2], config: "[Rn] 5f¹² 7s²", group: 3, period: 7, block: "f", category: "actinide", fact: "Найважчий елемент, який можна добути опроміненням нейтронами. Названий на честь Енріко Фермі." },
    { z: 101, symbol: "Md", nameUk: "Менделевій", mass: 258, massIsIsotope: true, neutrons: 157, shells: [2, 8, 18, 32, 31, 8, 2], config: "[Rn] 5f¹³ 7s²", group: 3, period: 7, block: "f", category: "actinide", fact: "Названий на честь Дмитра Менделєєва, автора періодичної системи. Перші досліди дали лише 17 атомів." },
    { z: 102, symbol: "No", nameUk: "Нобелій", mass: 259, massIsIsotope: true, neutrons: 157, shells: [2, 8, 18, 32, 32, 8, 2], config: "[Rn] 5f¹⁴ 7s²", group: 3, period: 7, block: "f", category: "actinide", fact: "Названий на честь Альфреда Нобеля, засновника Нобелівської премії." },
    { z: 103, symbol: "Lr", nameUk: "Лоуренсій", mass: 262, massIsIsotope: true, neutrons: 159, shells: [2, 8, 18, 32, 32, 8, 3], config: "[Rn] 5f¹⁴ 7s² 7p¹", group: 3, period: 7, block: "d", category: "actinide", fact: "ВИНЯТОК із правила заповнення: 7s² 7p¹ замість 6d¹ 7s². Завершує ряд актиноїдів." },
    { z: 104, symbol: "Rf", nameUk: "Резерфордій", mass: 267, massIsIsotope: true, neutrons: 163, shells: [2, 8, 18, 32, 32, 10, 2], config: "[Rn] 5f¹⁴ 6d² 7s²", group: 4, period: 7, block: "d", category: "transition", fact: "Перший елемент після актиноїдів. Названий на честь Ернеста Резерфорда, який відкрив атомне ядро." },
    { z: 105, symbol: "Db", nameUk: "Дубній", mass: 268, massIsIsotope: true, neutrons: 163, shells: [2, 8, 18, 32, 32, 11, 2], config: "[Rn] 5f¹⁴ 6d³ 7s²", group: 5, period: 7, block: "d", category: "transition", fact: "Названий на честь міста Дубна, де розташований інститут ядерних досліджень." },
    { z: 106, symbol: "Sg", nameUk: "Сіборгій", mass: 269, massIsIsotope: true, neutrons: 163, shells: [2, 8, 18, 32, 32, 12, 2], config: "[Rn] 5f¹⁴ 6d⁴ 7s²", group: 6, period: 7, block: "d", category: "transition", fact: "Названий на честь Гленна Сіборга ще за його життя." },
    { z: 107, symbol: "Bh", nameUk: "Борій", mass: 270, massIsIsotope: true, neutrons: 163, shells: [2, 8, 18, 32, 32, 13, 2], config: "[Rn] 5f¹⁴ 6d⁵ 7s²", group: 7, period: 7, block: "d", category: "transition", fact: "Названий на честь Нільса Бора, автора моделі атома з електронними оболонками." },
    { z: 108, symbol: "Hs", nameUk: "Гасій", mass: 269, massIsIsotope: true, neutrons: 161, shells: [2, 8, 18, 32, 32, 14, 2], config: "[Rn] 5f¹⁴ 6d⁶ 7s²", group: 8, period: 7, block: "d", category: "transition", fact: "Названий на честь німецької землі Гессен, де його добули 1984 року." },
    { z: 109, symbol: "Mt", nameUk: "Майтнерій", mass: 277, massIsIsotope: true, neutrons: 168, shells: [2, 8, 18, 32, 32, 15, 2], config: "[Rn] 5f¹⁴ 6d⁷ 7s²", group: 9, period: 7, block: "d", category: "transition", fact: "Названий на честь Лізи Майтнер, яка пояснила поділ ядра Урану." },
    { z: 110, symbol: "Ds", nameUk: "Дармштадтій", mass: 281, massIsIsotope: true, neutrons: 171, shells: [2, 8, 18, 32, 32, 16, 2], config: "[Rn] 5f¹⁴ 6d⁸ 7s²", group: 10, period: 7, block: "d", category: "transition", fact: "Названий на честь міста Дармштадт, де його синтезували 1994 року." },
    { z: 111, symbol: "Rg", nameUk: "Рентгеній", mass: 282, massIsIsotope: true, neutrons: 171, shells: [2, 8, 18, 32, 32, 17, 2], config: "[Rn] 5f¹⁴ 6d⁹ 7s²", group: 11, period: 7, block: "d", category: "transition", fact: "Названий на честь Вільгельма Рентгена, який відкрив рентгенівські промені." },
    { z: 112, symbol: "Cn", nameUk: "Коперницій", mass: 285, massIsIsotope: true, neutrons: 173, shells: [2, 8, 18, 32, 32, 18, 2], config: "[Rn] 5f¹⁴ 6d¹⁰ 7s²", group: 12, period: 7, block: "d", category: "transition", fact: "Названий на честь Миколая Коперника. Розрахунки передбачають, що він надзвичайно леткий." },
    { z: 113, symbol: "Nh", nameUk: "Ніхоній", mass: 286, massIsIsotope: true, neutrons: 173, shells: [2, 8, 18, 32, 32, 18, 3], config: "[Rn] 5f¹⁴ 6d¹⁰ 7s² 7p¹", group: 13, period: 7, block: "p", category: "postTransition", fact: "Перший елемент, відкритий в Азії; названий на честь Японії (Ніхон)." },
    { z: 114, symbol: "Fl", nameUk: "Флеровій", mass: 290, massIsIsotope: true, neutrons: 176, shells: [2, 8, 18, 32, 32, 18, 4], config: "[Rn] 5f¹⁴ 6d¹⁰ 7s² 7p²", group: 14, period: 7, block: "p", category: "postTransition", fact: "Названий на честь лабораторії імені Георгія Фльорова, де його синтезували." },
    { z: 115, symbol: "Mc", nameUk: "Московій", mass: 290, massIsIsotope: true, neutrons: 175, shells: [2, 8, 18, 32, 32, 18, 5], config: "[Rn] 5f¹⁴ 6d¹⁰ 7s² 7p³", group: 15, period: 7, block: "p", category: "postTransition", fact: "Визнаний 2015 року; його атоми розпадаються менш ніж за секунду." },
    { z: 116, symbol: "Lv", nameUk: "Ліверморій", mass: 293, massIsIsotope: true, neutrons: 177, shells: [2, 8, 18, 32, 32, 18, 6], config: "[Rn] 5f¹⁴ 6d¹⁰ 7s² 7p⁴", group: 16, period: 7, block: "p", category: "postTransition", fact: "Названий на честь Ліверморської національної лабораторії в США." },
    { z: 117, symbol: "Ts", nameUk: "Теннессин", mass: 294, massIsIsotope: true, neutrons: 177, shells: [2, 8, 18, 32, 32, 18, 7], config: "[Rn] 5f¹⁴ 6d¹⁰ 7s² 7p⁵", group: 17, period: 7, block: "p", category: "halogen", fact: "Найновіший за часом відкриття (2010). Названий на честь штату Теннессі." },
    { z: 118, symbol: "Og", nameUk: "Оганесон", mass: 294, massIsIsotope: true, neutrons: 176, shells: [2, 8, 18, 32, 32, 18, 8], config: "[Rn] 5f¹⁴ 6d¹⁰ 7s² 7p⁶", group: 18, period: 7, block: "p", category: "noble", fact: "Останній елемент сьомого періоду. Відомо лише кілька атомів; названий на честь Юрія Оганесяна." },
];

const PERIOD_RANGES = [[1, 2], [3, 10], [11, 18], [19, 36], [37, 54], [55, 86], [87, 118]];
const BLOCKS = ["s", "p", "d", "f"];

function periodForZ(z) {
    for (let i = 0; i < PERIOD_RANGES.length; i += 1) {
        if (z >= PERIOD_RANGES[i][0] && z <= PERIOD_RANGES[i][1]) return i + 1;
    }
    return -1;
}

/**
 * Everything the catalogue must satisfy, judged without looking at the embedded
 * copy: order, completeness and the shape the scenario reads. It returns the
 * problems found, so one checker judges the real list and a broken copy alike.
 */
function structureProblems(list, categories) {
    const problems = [];
    if (list.length !== 118) problems.push("expected 118 entries, got " + list.length);
    const seen = new Set();
    for (let i = 0; i < list.length; i += 1) {
        const e = list[i];
        const label = "entry " + (i + 1) + " (" + (e && e.symbol ? e.symbol : "?") + ")";
        if (e.z !== i + 1) problems.push(label + ": z is " + e.z + ", expected " + (i + 1));
        if (typeof e.symbol !== "string" || e.symbol === "") problems.push(label + ": empty symbol");
        if (seen.has(e.symbol)) problems.push(label + ": duplicate symbol " + e.symbol);
        seen.add(e.symbol);
        if (typeof e.name !== "string" || e.name === "") problems.push(label + ": empty name");
        if (typeof e.config !== "string" || e.config === "") problems.push(label + ": empty config");
        if (typeof e.fact !== "string" || e.fact === "") problems.push(label + ": empty fact");
        if (!BLOCKS.includes(e.block)) problems.push(label + ": block is " + e.block + ", outside s/p/d/f");
        if (!categories.includes(e.category)) problems.push(label + ": unknown category " + e.category);
        if (typeof e.mass !== "number" || !Number.isFinite(e.mass) || e.mass <= 0) {
            problems.push(label + ": mass is " + e.mass);
        }
        if (!Number.isInteger(e.neutrons) || e.neutrons < 0) problems.push(label + ": neutrons " + e.neutrons);
        if (!Number.isInteger(e.group) || e.group < 1 || e.group > 18) problems.push(label + ": group " + e.group);
        if (!Array.isArray(e.shells) || e.shells.length === 0) problems.push(label + ": no shells");
        else {
            if (e.shells.some((n) => !Number.isInteger(n) || n < 0)) {
                problems.push(label + ": bad shell occupancy " + JSON.stringify(e.shells));
            }
            const sum = e.shells.reduce((a, b) => a + b, 0);
            if (sum !== e.z) problems.push(label + ": shells sum to " + sum + ", z is " + e.z);
        }
        const expectedPeriod = periodForZ(e.z);
        if (e.period !== expectedPeriod) {
            problems.push(label + ": period " + e.period + ", expected " + expectedPeriod);
        }
    }
    return problems;
}

/** The fields an `ElementInfo` carries, mapped from one prepared data row. */
function elementFromData(d) {
    return {
        z: d.z, symbol: d.symbol, name: d.nameUk, mass: d.mass, neutrons: d.neutrons,
        shells: d.shells.slice(), config: d.config, group: d.group, period: d.period,
        block: d.block, category: d.category, fact: d.fact,
    };
}

test("DW-1.1 (AC-24) — 118 ordered entries, shells summing to z, block in s/p/d/f", () => {
    const mod = loadAtomModule("elements");
    const ELEMENTS = mod.ELEMENTS;
    assert.equal(ELEMENTS.length, 118);
    assert.equal(ELEMENTS.map((e) => e.z).join(","), Array.from({ length: 118 }, (_, i) => i + 1).join(","));
    assert.equal(new Set(ELEMENTS.map((e) => e.symbol)).size, 118, "the 118 symbols must be distinct");
    assert.deepEqual(structureProblems(ELEMENTS, Object.keys(mod.CATEGORY)), []);
    assert.deepEqual(mod.validateShells(), []);
    assert.equal(mod.CATEGORY.lanthanide.label, "Лантаноїд");
    assert.equal(mod.CATEGORY.actinide.label, "Актиноїд");
    assert.equal(mod.byZ(118).symbol, "Og");
});

test("DW-1.2 — every field of z 37…118 equals the prepared data", () => {
    const mod = loadAtomModule("elements");
    assert.equal(PREPARED.length, 82);
    const byZ = new Map(PREPARED.map((d) => [d.z, d]));
    assert.equal(mod.ELEMENTS.filter((e) => e.z >= 37).length, 82, "all 82 new entries must be present");
    for (const e of mod.ELEMENTS.slice(36)) {
        const d = byZ.get(e.z);
        assert.ok(d, "no prepared entry for z " + e.z);
        assert.deepStrictEqual(e, elementFromData(d), "z " + e.z + " (" + e.symbol + ")");
    }
});

test("DW-1.3 (U-12) — the text of entries 1…36 is still the base's", () => {
    const text = readFileSync(ELEMENTS_PATH, "utf8").replace(/\r\n/g, "\n");
    const from = text.indexOf("{ z: 1, symbol: \"H\"");
    const kr = text.indexOf("z: 36, symbol: \"Kr\"");
    assert.ok(from >= 0 && kr > from, "entries 1…36 are not in the file");
    const end = text.indexOf("},", kr) + 1;
    const digest = createHash("sha256").update(text.slice(from, end), "utf8").digest("hex");
    assert.equal(digest, BASE_SHA_ENTRIES_1_36);
});

test("DW-1.4 — the same checker reports a broken copy of the list", () => {
    const mod = loadAtomModule("elements");
    const categories = Object.keys(mod.CATEGORY);
    const problemsOf = (list) => structureProblems(list, categories);
    assert.deepEqual(problemsOf(structuredClone(mod.ELEMENTS)), [], "an untouched copy must pass");

    const swapped = structuredClone(mod.ELEMENTS);
    const first = swapped[36];
    swapped[36] = swapped[37];
    swapped[37] = first;
    assert.ok(problemsOf(swapped).some((p) => p.includes("Rb")), "a swapped pair went unreported");
    assert.ok(problemsOf(swapped).some((p) => p.includes("Sr")), "a swapped pair went unreported");

    const wrongSum = structuredClone(mod.ELEMENTS);
    wrongSum[36].shells[3] += 1;
    assert.ok(problemsOf(wrongSum).some((p) => p.startsWith("entry 37") && p.includes("shells sum")),
        "a wrong shell sum went unreported");

    const emptyFact = structuredClone(mod.ELEMENTS);
    emptyFact[55].fact = "";
    assert.ok(problemsOf(emptyFact).some((p) => p.startsWith("entry 56") && p.includes("empty fact")),
        "an empty fact went unreported");

    const wrongBlock = structuredClone(mod.ELEMENTS);
    wrongBlock[0].block = "g";
    assert.ok(problemsOf(wrongBlock).some((p) => p.includes("outside s/p/d/f")),
        "a block outside s/p/d/f went unreported");
});

test("DW-1.5 — the header cites every source and marks 109…118 as predicted", () => {
    const text = readFileSync(ELEMENTS_PATH, "utf8");
    const header = text.slice(0, text.indexOf("import {"));
    for (const needle of [
        "ciaaw.org/abridged-atomic-weights.htm",
        "ciaaw.org/isotopic-abundances.htm",
        "pubchem.ncbi.nlm.nih.gov/periodic-table",
        "IUPAC Periodic Table of 4 May 2022",
        "NIST ASD",
        "uk.wikipedia",
        "2026-11-30",
        "109…118",
    ]) {
        assert.ok(header.includes(needle), "the header does not cite " + needle);
    }
    assert.ok(header.includes("calculated or predicted"),
        "109…118 are not marked calculated or predicted");
});