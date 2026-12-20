// src/data/foodImagesBrowser.js
// Browser/Vite-only asset bindings that populate FOOD_IMAGES before catalog consumers run.

import salmonImg from '../assets/images/meal_grilled_salmon_1794652346249.jpg';
import avocadoEggsImg from '../assets/images/meal_avocado_eggs_1794652346307.jpg';
import quinoaBowlImg from '../assets/images/meal_quinoa_bowl_1794652346542.jpg';
import berryYogurtImg from '../assets/images/meal_berry_yogurt_1794652347097.jpg';
import recoverySoupImg from '../assets/images/meal_recovery_soup_1794652347608.jpg';
import bdParathaImg from '../assets/images/bd_paratha_breakfast_1794827750216.jpg';
import bdRiceBhortaDalImg from '../assets/images/bd_rice_bhorta_dal_1794827750480.jpg';
import bdFishCurryImg from '../assets/images/bd_fish_curry_rice_1794827752313.jpg';
import bdPithaImg from '../assets/images/bd_pitha_platter_1794827752415.jpg';
import bdKhichuriImg from '../assets/images/bd_khichuri_dal_soup_1794827752542.jpg';
import bdJauPorridgeImg from '../assets/images/bd_jau_porridge_1794973726151.jpg';
import bdGingerTeaImg from '../assets/images/bd_ginger_tea_1794973726728.jpg';
import bdDoiMilkImg from '../assets/images/bd_doi_milk_recovery_1794973726511.jpg';
import bdPolaoRoastImg from '../assets/images/bd_polao_roast_1794973727453.jpg';
import bdColdTeaRutiImg from '../assets/images/bd_cold_tea_ruti_1794974437349.jpg';
import bdColdDalSoupRiceImg from '../assets/images/bd_cold_dal_soup_rice_1794974437451.jpg';
import bdColdLemonHoneyImg from '../assets/images/bd_cold_lemon_honey_1794974435939.jpg';
import bdColdChickenSoupRiceImg from '../assets/images/bd_cold_chicken_soup_rice_1794974437633.jpg';
import bdThroatMilkBreadImg from '../assets/images/bd_throat_milk_bread_1794976821077.jpg';
import bdThroatDalRiceImg from '../assets/images/bd_throat_dal_rice_1794976820601.jpg';
import bdThroatGingerInfusionImg from '../assets/images/bd_throat_ginger_infusion_1794976821973.jpg';
import bdThroatFishBrothRiceImg from '../assets/images/bd_throat_fish_broth_rice_1794976822839.jpg';
import bdMuriChanachurImg from '../assets/images/bd_muri_chanachur_1794978390797.jpg';
import bdWarmGingerTeaRutiImg from '../assets/images/bd_warm_ginger_tea_ruti.jpg';
import { registerFoodImages } from './foodImagesRegistry.js';

registerFoodImages({
  salmon: salmonImg,
  avocadoEggs: avocadoEggsImg,
  quinoaBowl: quinoaBowlImg,
  berryYogurt: berryYogurtImg,
  recoverySoup: recoverySoupImg,
  bdFishCurry: bdFishCurryImg,
  bdParatha: bdParathaImg,
  bdRiceBhortaDal: bdRiceBhortaDalImg,
  bdPitha: bdPithaImg,
  bdKhichuri: bdKhichuriImg,
  bdJauPorridge: bdJauPorridgeImg,
  bdGingerTea: bdGingerTeaImg,
  bdDoiMilk: bdDoiMilkImg,
  bdPolaoRoast: bdPolaoRoastImg,
  bdColdTeaRuti: bdColdTeaRutiImg,
  bdColdDalSoupRice: bdColdDalSoupRiceImg,
  bdColdLemonHoney: bdColdLemonHoneyImg,
  bdColdChickenSoupRice: bdColdChickenSoupRiceImg,
  bdThroatMilkBread: bdThroatMilkBreadImg,
  bdThroatDalRice: bdThroatDalRiceImg,
  bdThroatGingerInfusion: bdThroatGingerInfusionImg,
  bdThroatFishBrothRice: bdThroatFishBrothRiceImg,
  bdMuriChanachur: bdMuriChanachurImg,
  bdWarmGingerTeaRuti: bdWarmGingerTeaRutiImg,
});
