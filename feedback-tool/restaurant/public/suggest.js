// Taiyar suggestions: customer ki chuni hui rating aur reasons se hi. Kabhi English, kabhi Hinglish.
const OPEN = {
  en: [
    ["I had a very bad experience at {r}.", "My visit to {r} was really poor.", "I am very unhappy with my visit to {r}."],
    ["My experience at {r} was disappointing.", "My visit to {r} was not good.", "{r} did not meet my expectations today."],
    ["My visit to {r} was okay.", "It was an average experience at {r}.", "{r} was fine, but not great."],
    ["I had a good experience at {r}.", "I enjoyed my visit to {r}.", "It was a nice time at {r}."],
    ["I had an excellent experience at {r}.", "I really loved my visit to {r}.", "{r} was wonderful today."]
  ],
  hi: [
    ["{r} mein mera anubhav bahut kharab raha.", "Aaj {r} aakar bilkul achha nahi laga.", "{r} ki is visit se main bahut naraaz hoon."],
    ["{r} mein anubhav nirash karne wala tha.", "Aaj {r} mein maza nahi aaya.", "{r} se jitni umeed thi utna nahi mila."],
    ["{r} mein anubhav theek-thaak raha.", "Aaj {r} ka experience average tha.", "{r} theek tha, par kuch khaas nahi."],
    ["{r} mein mera anubhav achha raha.", "Aaj {r} aakar achha laga.", "{r} mein achha samay bita."],
    ["{r} mein mera anubhav shandaar raha.", "{r} aakar bahut maza aaya.", "Aaj {r} ne dil khush kar diya."]
  ]
};
// reason: { en: [[achha], [sudhar]], hi: [[achha], [sudhar]] }
const POINTS = {
  food: { en: [["The food was tasty.", "I enjoyed the food."], ["The food could be better.", "The taste of the food needs work."]],
          hi: [["Khana swadisht tha.", "Khane ka swaad achha laga."], ["Khana aur behtar ho sakta tha.", "Khane ke swaad par dhyan dena chahiye."]] },
  service: { en: [["The service was good.", "The service was quick and polite."], ["The service needs to improve.", "The service was not up to the mark."]],
             hi: [["Service achhi thi.", "Service jaldi aur achhi mili."], ["Service mein sudhar chahiye.", "Service theek nahi lagi."]] },
  ambience: { en: [["I liked the ambience.", "The ambience was pleasant."], ["The ambience could be better.", "The ambience needs some work."]],
              hi: [["Mahaul bahut achha tha.", "Jagah ka mahaul pasand aaya."], ["Mahaul aur behtar ho sakta hai.", "Mahaul par thoda dhyan chahiye."]] },
  staff: { en: [["The staff were friendly.", "The staff took good care of us."], ["The staff could be more attentive.", "The staff behaviour needs to improve."]],
           hi: [["Staff ka vyavhaar achha tha.", "Staff ne achhe se dhyan rakha."], ["Staff ko aur dhyan dena chahiye.", "Staff ke vyavhaar mein sudhar chahiye."]] },
  price: { en: [["The prices were fair.", "The prices felt reasonable."], ["The prices felt high.", "The price was more than expected."]],
           hi: [["Daam bilkul sahi the.", "Rate theek lage."], ["Daam zyada lage.", "Rate umeed se zyada the."]] },
  cleanliness: { en: [["The place was clean.", "Everything was neat and clean."], ["Cleanliness needs more attention.", "The place could be cleaner."]],
                 hi: [["Jagah saaf-suthri thi.", "Safai achhi thi."], ["Safai par zyada dhyan chahiye.", "Jagah aur saaf ho sakti thi."]] },
  "value for money": { en: [["It was good value for money.", "Well worth the money."], ["It did not feel like good value for money.", "It was not worth the price."]],
                       hi: [["Paisa vasool laga.", "Daam ke hisaab se badhiya tha."], ["Paisa vasool nahi laga.", "Daam ke hisaab se kam laga."]] },
  other: { en: [[], []], hi: [[], []] }
};
const END = {
  en: [["Overall, I am not happy with my visit.", "I hope this gets better."], ["Overall, there is room to improve.", "A few things can be better."], ["Overall, I am happy with my visit.", "I would like to visit again."]],
  hi: [["Kul milakar main khush nahi hoon.", "Umeed hai ise sudhara jayega."], ["Kul milakar sudhar ki gunjaish hai.", "Kuch cheezein behtar ho sakti hain."], ["Kul milakar main khush hoon.", "Dobara zaroor aana chahunga."]]
};
export const newStyle = () => ({ lang: Math.random() < .5 ? "en" : "hi", seed: Math.floor(Math.random() * 1000) });

export function suggestion({ rating, reasons, name, style, detailed, own = [], ownOnly = false }) {
  const { lang, seed } = style, pick = (list, i = 0) => list[(seed + i) % list.length], good = rating >= 4;
  const built = OPEN[lang][rating - 1];
  const openers = own.length ? (ownOnly ? own : [...own, ...built]) : built;
  const points = reasons.map((r, i) => {
    const known = POINTS[r.toLowerCase()];
    if (known) return pick(known[lang][good ? 0 : 1].length ? known[lang][good ? 0 : 1] : [""], i);
    // owner ke apne reason button
    return lang === "en" ? (good ? `${r} was good.` : `${r} needs improvement.`) : (good ? `${r} achha laga.` : `${r} mein sudhar chahiye.`);
  }).filter(Boolean);
  const parts = [pick(openers).replaceAll("{r}", name).replaceAll("{restaurant}", name), ...(detailed ? points : points.slice(0, 1))];
  if (detailed) parts.push(pick(END[lang][rating >= 4 ? 2 : rating === 3 ? 1 : 0], 1));
  return parts.join(" ");
}
