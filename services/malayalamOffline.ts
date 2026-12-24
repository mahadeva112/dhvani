/**
 * Malayalam spellings for when Google Input Tools cannot be reached.
 *
 * Typed Malayalam leaves out what the script needs: "l" is ല or ള, "n" is ന or ണ, "r" is ര or റ,
 * "a" and "o" are long or short, a letter is doubled or not. Three things settle most of it here:
 * whole words, the beginnings of words (their endings are then worked out: ലോക + "athil" is
 * ലോകത്തിൽ), and rules for the endings themselves. None of it is used while Google answers.
 */

/** Parses "roman native" pairs, one after another. */
const pairs = (list: string): Map<string, string> => {
  const parts = list.trim().split(/\s+/);
  const map = new Map<string, string>();
  for (let i = 0; i + 1 < parts.length; i += 2) map.set(parts[i], parts[i + 1].normalize('NFC'));
  return map;
};

/** Whole words the endings below would get wrong, or that take none. */
const WORDS = pairs(`
  manushyan മനുഷ്യൻ shishyan ശിഷ്യൻ jeevan ജീവൻ njan ഞാൻ nee നീ avan അവൻ aval അവൾ ivan ഇവൻ ival ഇവൾ avar അവർ ivar ഇവർ avaru അവര് naam നാം nam നാം nammal നമ്മൾ njangal ഞങ്ങൾ ningal നിങ്ങൾ
  avanu അവന് ivanu ഇവന് athu അത് ithu ഇത് eth ഏത് ethu ഏത് ee ഈ aa ആ oru ഒരു aaru ആര് aar ആര് aare ആരെ aarum ആരും aarude ആരുടെ
  athe അതെ alla അല്ല alle അല്ലേ illa ഇല്ല ille ഇല്ലേ undo ഉണ്ടോ undu ഉണ്ട് und ഉണ്ട് aano ആണോ aanu ആണ് aan ആണ് enna എന്ന ennu എന്ന് ennum എന്നും ennal എന്നാൽ ennaal എന്നാൽ enno എന്നോ
  innu ഇന്ന് annu അന്ന് innale ഇന്നലെ naale നാളെ nale നാളെ ippol ഇപ്പോൾ appol അപ്പോൾ eppol എപ്പോൾ ippozhum ഇപ്പോഴും appozhum അപ്പോഴും eppozhum എപ്പോഴും ippo ഇപ്പോ appo അപ്പോ eppo എപ്പോ
  ivide ഇവിടെ avide അവിടെ evide എവിടെ evidey എവിടെ enthu എന്ത് entha എന്താ enthaa എന്താ enthe എന്തേ engane എങ്ങനെ angane അങ്ങനെ ingane ഇങ്ങനെ engine എങ്ങനെ ethra എത്ര ithra ഇത്ര athra അത്ര
  onnu ഒന്ന് randu രണ്ട് moonnu മൂന്ന് naalu നാല് nalu നാല് anchu അഞ്ച് anju അഞ്ച് aaru ആര് ezhu ഏഴ് ettu എട്ട് onpathu ഒൻപത് onbathu ഒൻപത് pathu പത്ത് nooru നൂറ് aayiram ആയിരം laksham ലക്ഷം kodi കോടി
  onnum ഒന്നും onne ഒന്നേ orikkal ഒരിക്കൽ orikkalum ഒരിക്കലും oro ഓരോ ororuthar ഓരോരുത്തർ orumichu ഒരുമിച്ച് orupad ഒരുപാട് orupadu ഒരുപാട് oruvan ഒരുവൻ oral ഒരാൾ oraal ഒരാൾ
  kondu കൊണ്ട് vendi വേണ്ടി venda വേണ്ട venam വേണം veno വേണോ vere വേറെ verum വെറും veruthe വെറുതെ veendum വീണ്ടും vare വരെ valare വളരെ vallare വളരെ valiya വലിയ
  pinne പിന്നെ pinneyum പിന്നെയും pakshe പക്ഷേ pole പോലെ polum പോലും poleyum പോലെയും koode കൂടെ kude കൂടെ koodi കൂടി koodathe കൂടാതെ munpu മുൻപ് munp മുൻപ് mumbu മുമ്പ് munbu മുൻപ് sesham ശേഷം shesham ശേഷം
  aduthu അടുത്ത് aduth അടുത്ത് aduththu അടുത്ത് akathu അകത്ത് purathu പുറത്ത് puratth പുറത്ത് akale അകലെ mele മേലെ thaazhe താഴെ thazhe താഴെ mukalil മുകളിൽ idayil ഇടയിൽ idakku ഇടയ്ക്ക് nere നേരെ
  kurichu കുറിച്ച് thirichu തിരിച്ച് ellam എല്ലാം ellaam എല്ലാം ella എല്ലാ ellaa എല്ലാ ellarum എല്ലാരും chila ചില pala പല palarum പലരും chilar ചിലർ palar പലർ mattu മറ്റു matte മറ്റേ mattullavar മറ്റുള്ളവർ
  mathi മതി mathram മാത്രം mathrame മാത്രമേ mathramalla മാത്രമല്ല maathram മാത്രം maathrame മാത്രമേ thanne തന്നെ thane തന്നെ aake ആകെ aaya ആയ aayi ആയി aayum ആയും aayal ആയാൽ aayaal ആയാൽ aakum ആകും aavum ആവും aayirunnu ആയിരുന്നു aayirikkum ആയിരിക്കും
  amma അമ്മ ammaye അമ്മയെ achan അച്ഛൻ achane അച്ഛനെ achante അച്ഛന്റെ appan അപ്പൻ ammavan അമ്മാവൻ ammayi അമ്മായി chettan ചേട്ടൻ chettante ചേട്ടന്റെ chechi ചേച്ചി chechiyude ചേച്ചിയുടെ aniyan അനിയൻ aniyathi അനിയത്തി makan മകൻ makane മകനെ makal മകൾ makkal മക്കൾ mone മോനേ mole മോളേ
  muthassi മുത്തശ്ശി muthachan മുത്തച്ഛൻ bharyaye ഭാര്യയെ bharya ഭാര്യ bharthavu ഭർത്താവ് kuttikal കുട്ടികൾ aalkkar ആൾക്കാർ aalukal ആളുകൾ sthree സ്ത്രീ sthreekal സ്ത്രീകൾ suhruthu സുഹൃത്ത് suhruthukkal സുഹൃത്തുക്കൾ
  daivam ദൈവം deivam ദൈവം dhaivam ദൈവം guru ഗുരു guruvum ഗുരുവും sadhguru സദ്ഗുരു sadguru സദ്ഗുരു yogi യോഗി yoga യോഗ yogaa യോഗ isha ഈഷ shiva ശിവ shivan ശിവൻ siva ശിവ
  kriya ക്രിയ sadhana സാധന saadhana സാധന mudra മുദ്ര chakra ചക്ര nadi നദി naadi നാഡി surya സൂര്യ soorya സൂര്യ sooryan സൂര്യൻ chandran ചന്ദ്രൻ bhoomi ഭൂമി vaayu വായു vayu വായു agni അഗ്നി jalam ജലം mannu മണ്ണ് vinnu വിണ്ണ് kaattu കാറ്റ് kaatu കാറ്റ്
  vazhi വഴി vaazhkka വാഴ്ക shari ശരി sheri ശരി seri ശരി sariyaanu ശരിയാണ് thettu തെറ്റ് thettaanu തെറ്റാണ് puthiya പുതിയ pazhaya പഴയ cheriya ചെറിയ nalla നല്ല nallathu നല്ലത് cheetha ചീത്ത thee തീ theeyil തീയിൽ vaathil വാതിൽ kazhiyu കഴിയൂ shathru ശത്രു
  ividuthe ഇവിടുത്തെ avidutthe അവിടുത്തെ iniyum ഇനിയും ini ഇനി appam അപ്പം choru ചോറ് chaya ചായ chaaya ചായ kaappi കാപ്പി paal പാൽ meen മീൻ pazham പഴം mutta മുട്ട
  naadu നാട് veedu വീട് kaadu കാട് kadal കടൽ puzha പുഴ mazha മഴ veyil വെയിൽ malayalam മലയാളം keralam കേരളം tamil തമിഴ് hindi ഹിന്ദി india ഇന്ത്യ school സ്കൂൾ phone ഫോൺ car കാർ bus ബസ് train ട്രെയിൻ video വീഡിയോ
  nandi നന്ദി namaskaram നമസ്കാരം namaste നമസ്തേ swagatham സ്വാഗതം kshamikku ക്ഷമിക്കൂ
  va വാ vaa വാ po പോ poo പൂ kai കൈ kaal കാൽ kaalu കാല് kannu കണ്ണ് mookku മൂക്ക് vaayi വായി thala തല peru പേര് vila വില divasam ദിവസം raathri രാത്രി rathri രാത്രി raavile രാവിലെ ravile രാവിലെ vaikunneram വൈകുന്നേരം uchakku ഉച്ചയ്ക്ക്
  kandu കണ്ടു kettu കേട്ടു vittu വിട്ടു ittu ഇട്ടു kitti കിട്ടി patti പറ്റി pattum പറ്റും pattilla പറ്റില്ല ninnu നിന്ന് vannu വന്നു poyi പോയി chaththu ചത്തു thinnu തിന്നു koduthu കൊടുത്തു eduthu എടുത്തു cheythu ചെയ്തു peythu പെയ്തു
`);

/**
 * Beginnings of words, each ending in a consonant whose vowel the rest of the word brings:
 * "lok" ലോക + "am" ലോകം, + "athil" ലോകത്തിൽ, + "athinte" ലോകത്തിന്റെ.
 */
const STEMS = pairs(`
  njangal ഞങ്ങള ningal നിങ്ങള nammal നമ്മള aval അവള ival ഇവള avar അവര ellavar എല്ലാവര ellaavar എല്ലാവര palar പലര chilar ചിലര mattullavar മറ്റുള്ളവര ororuthar ഓരോരുത്തര aval അവള
  enthin എന്തിന athin അതിന ithin ഇതിന manushyan മനുഷ്യന manushy മനുഷ്യ aal ആള aalk ആളുക kuttikal കുട്ടികള kutt കുട്ട janangal ജനങ്ങള jan ജന purush പുരുഷ suhruth സുഹൃത്ത
  lok ലോക yog യോഗ yogiy യോഗിയ rog രോഗ bhog ഭോഗ guruv ഗുരുവ sadhguruv സദ്ഗുരുവ sadguruv സദ്ഗുരുവ shishy ശിഷ്യ gurukkanm ഗുരുക്കന്മ gurukkanmaar ഗുരുക്കന്മാര
  jeevith ജീവിത jeev ജീവ jeevan ജീവന shareer ശരീര sharir ശരീര manass മനസ്സ manas മനസ്സ buddhiy ബുദ്ധിയ buddhi ബുദ്ധിയ hriday ഹൃദയ hrudhay ഹൃദയ aathmav ആത്മാവ athmav ആത്മാവ aathm ആത്മ praan പ്രാണ pran പ്രാണ pranayam പ്രാണായാമ
  shwas ശ്വാസ shwaas ശ്വാസ swaas ശ്വാസ vishwas വിശ്വാസ vishwaas വിശ്വാസ viswas വിശ്വാസ swayam സ്വയമ swathanthr സ്വതന്ത്ര swabhav സ്വഭാവ swapn സ്വപ്ന swanth സ്വന്ത
  sathy സത്യ satyam സത്യമ dharm ധർമ്മ karm കർമ്മ bhakth ഭക്ത mukth മുക്ത moksh മോക്ഷ dhyan ധ്യാന dhyaan ധ്യാന aasan ആസന deiv ദൈവ daiv ദൈവ dhaiv ദൈവ kshethr ക്ഷേത്ര kshetr ക്ഷേത്ര prarthan പ്രാർത്ഥന praarthan പ്രാർത്ഥന sadhan സാധന saadhan സാധന
  aanand ആനന്ദ anand ആനന്ദ santhosh സന്തോഷ sandhosh സന്തോഷ dukh ദുഃഖ duhkh ദുഃഖ sukh സുഖ samadhan സമാധാന samaadhan സമാധാന shanth ശാന്ത shaanth ശാന്ത sneh സ്നേഹ bhay ഭയ deshy ദേഷ്യ kop കോപ vishamam വിഷമമ visham വിഷമ vedan വേദന
  vikar വികാര vikaar വികാര vichar വിചാര vichaar വിചാര chinth ചിന്ത bhavan ഭാവന bhaavan ഭാവന bhaav ഭാവ bhav ഭാവ bodh ബോധ bodhy ബോധ്യ anubhav അനുഭവ anubhoothi അനുഭൂതിയ arth അർത്ഥ artth അർത്ഥ uddesh ഉദ്ദേശ്യ lakshy ലക്ഷ്യ
  shakth ശക്ത oorj ഊർജ urj ഊർജ prakruth പ്രകൃത prakrith പ്രകൃത prakrithi പ്രകൃതിയ prapanch പ്രപഞ്ച aakash ആകാശ akash ആകാശ bhoomiy ഭൂമിയ samudr സമുദ്ര velich വെളിച്ച irutt ഇരുട്ട
  prashn പ്രശ്ന prasn പ്രശ്ന uthar ഉത്തര uttar ഉത്തര utharavaad ഉത്തരവാദ chody ചോദ്യ choday ചോദ്യ karan കാരണ kaaran കാരണ kaary കാര്യ kary കാര്യ sthal സ്ഥല sthaan സ്ഥാന sthan സ്ഥാന samay സമയ kaal കാല neram നേരമ ner നേര varsh വർഷ maas മാസ divas ദിവസ nimish നിമിഷ kshan ക്ഷണ aazhch ആഴ്ച
  sambhav സംഭവ sambandh സംബന്ധ bandh ബന്ധ samooh സമൂഹ samuh സമൂഹ kudumb കുടുംബ raajy രാജ്യ rajy രാജ്യ raashtr രാഷ്ട്ര desh ദേശ pradesh പ്രദേശ upadesh ഉപദേശ bharath ഭാരത bhaarath ഭാരത keral കേരള malayal മലയാള bhaash ഭാഷ bhash ഭാഷ samskar സംസ്കാര samskaar സംസ്കാര charithr ചരിത്ര paramparyam പാരമ്പര്യമ
  pradhany പ്രാധാന്യ praadhaany പ്രാധാന്യ pradhan പ്രധാന pradhaan പ്രധാന pravarth പ്രവർത്ത pravarthan പ്രവർത്തന upayog ഉപയോഗ prayog പ്രയോഗ prayojan പ്രയോജന anugrah അനുഗ്രഹ aagrah ആഗ്രഹ agrah ആഗ്രഹ shram ശ്രമ shraddh ശ്രദ്ധ shradh ശ്രദ്ധ nishabd നിശ്ശബ്ദ shabd ശബ്ദ vyayam വ്യായാമ vyayaam വ്യായാമ vyakth വ്യക്ത vyathyas വ്യത്യാസ vyathyaas വ്യത്യാസ vidy വിദ്യ vidyarth വിദ്യാർത്ഥ aarogy ആരോഗ്യ arogy ആരോഗ്യ
  bhakshan ഭക്ഷണ vell വെള്ള velli വെള്ളിയ pustak പുസ്തക pusthak പുസ്തക kath കഥ kavith കവിത sangeeth സംഗീത paatt പാട്ട kshem ക്ഷേമ sahay സഹായ sahaay സഹായ avashy ആവശ്യ aavashy ആവശ്യ avakash അവകാശ sharady ശരദ്യ saadhy സാധ്യ sadhy സാധ്യ asadhy അസാധ്യ nishchay നിശ്ചയ theerumaan തീരുമാന theeruman തീരുമാന
  maran മരണ janan ജനന janm ജന്മ jan ജന mar മര maram മരമ mrug മൃഗ mrig മൃഗ pakshi പക്ഷിയ pakshik പക്ഷിക krishi കൃഷിയ krushi കൃഷിയ krishikkaar കൃഷിക്കാര karshak കർഷക
  kaan കാണ kan കാണ kand കണ്ട kandeth കണ്ടെത്ത kelkk കേൾക്ക kett കേട്ട ket കേട്ട par പറ paran പറഞ്ഞ paranj പറഞ്ഞ paray പറയ ari അറിയ ariy അറിയ arinj അറിഞ്ഞ ariv അറിവ marann മറന്ന marakk മറക്ക kur കുറ kurachh കുറച്ച kurach കുറച്ച
  maar മാറ maatt മാറ്റ matt മറ്റ purath പുറത്ത thurann തുറന്ന thurakk തുറക്ക urang ഉറങ്ങ urakk ഉറക്ക urakkam ഉറക്കമ chir ചിര chirikk ചിരിക്ക chodikk ചോദിക്ക chodich ചോദിച്ച padikk പഠിക്ക padich പഠിച്ച padippikk പഠിപ്പിക്ക ezhuth എഴുത
  po പോ pok പോക pov പോവ poy പോയ poyirunn പോയിരുന്ന varatt വരട്ട var വര vann വന്ന vech വെച്ച vekk വെക്ക tharunn തരുന്ന edukk എടുക്ക eduth എടുത്ത kodukk കൊടുക്ക koduth കൊടുത്ത kond കൊണ്ട kondirunn കൊണ്ടിരുന്ന kondirikk കൊണ്ടിരിക്ക kond കൊണ്ട kall കല്ല koll കൊല്ല ponn പൊന്ന
  adakk അടക്ക adach അടച്ച nadakk നടക്ക nadann നടന്ന nadath നടത്ത vilikk വിളിക്ക vilich വിളിച്ച kalikk കളിക്ക kalich കളിച്ച kal കള pullik പുള്ളിക thull തുള്ള ull ഉള്ള ullath ഉള്ളത mukal മുകള pinn പിന്ന munn മുന്ന
  orkk ഓർക്ക orth ഓർത്ത orm ഓർമ്മ ormm ഓർമ്മ tholkk തോൽക്ക thonn തോന്ന nokk നോക്ക nokki നോക്കിയ cher ചേര chernn ചേർന്ന cherkk ചേർക്ക theer തീര theerch തീർച്ച theernn തീർന്ന nirth നിർത്ത nilkk നിൽക്ക valar വളര valarnn വളർന്ന uyar ഉയര uyarnn ഉയർന്ന thakar തകര
  sheel ശീല swasth സ്വസ്ഥ sthapikk സ്ഥാപിക്ക sthaapikk സ്ഥാപിക്ക sthithi സ്ഥിതിയ avasth അവസ്ഥ avastha അവസ്ഥയ sthir സ്ഥിര saahachary സാഹചര്യ sahachary സാഹചര്യ samsaar സംസാര samsar സംസാര samsaarikk സംസാരിക്ക samrakshan സംരക്ഷണ samraksh സംരക്ഷ rakshikk രക്ഷിക്ക pariksh പരീക്ഷ
  joli ജോലിയ mesh മേശ mosh മോശ dosh ദോഷ school സ്കൂള doctor ഡോക്ടര hospital ഹോസ്പിറ്റല computer കമ്പ്യൂട്ടര phon ഫോണ panam പണമ pan പണ pani പണിയ venn വെണ്ണ vayas വയസ്സ vayar വയറ per പേര vaathil വാതില vaakk വാക്ക vakk വാക്ക
  poornn പൂർണ്ണ poorn പൂർണ്ണ purnn പൂർണ്ണ gun ഗുണ gaurav ഗൗരവ kashtapp കഷ്ടപ്പ kashtapaad കഷ്ടപ്പാട kasht കഷ്ട isht ഇഷ്ട ishtapp ഇഷ്ടപ്പ nasht നഷ്ട spasht സ്പഷ്ട drushti ദൃഷ്ടിയ drishti ദൃഷ്ടിയ sundar സുന്ദര saundary സൗന്ദര്യ soundary സൗന്ദര്യ manohar മനോഹര adbhuth അത്ഭുത athbhuth അത്ഭുത
  adyam ആദ്യമ aadyam ആദ്യമ aady ആദ്യ avasan അവസാന avasaan അവസാന avasaram അവസരമ thudakk തുടക്ക thudang തുടങ്ങ orung ഒരുങ്ങ uyir ഉയിര unar ഉണര unarv ഉണർവ്വ anth അന്ത antharik ആന്തരിക aantharik ആന്തരിക adhyathmik ആധ്യാത്മിക aadhyaathmik ആധ്യാത്മിക aathmeey ആത്മീയ
  gyan ജ്ഞാന jnan ജ്ഞാന jnaan ജ്ഞാന bhagy ഭാഗ്യ bhaagy ഭാഗ്യ yogy യോഗ്യ nandiy നന്ദിയ kann കണ്ണ mann മണ്ണ kuny കുഞ്ഞ kunj കുഞ്ഞ koch കൊച്ച vidyaarth വിദ്യാർത്ഥ adhyapak അദ്ധ്യാപക adhyaapak അദ്ധ്യാപക
  kadh കഥ padan പഠന anwesh അന്വേഷ anvesh അന്വേഷ anweshan അന്വേഷണ valarth വളർത്ത thanupp തണുപ്പ cherupp ചെറുപ്പ kizhakk കിഴക്ക padinjar പടിഞ്ഞാറ thekk തെക്ക vadakk വടക്ക chutt ചുറ്റ thilang തിളങ്ങ
  velicch വെളിച്ച vellich വെളിച്ച veluth വെളുത്ത karuth കറുത്ത chuvann ചുവന്ന niram നിറമ mazh മഴ puzh പുഴ kul കുള kulir കുളിര choodu ചൂട 
  prem പ്രേമ sev സേവ sevan സേവന daan ദാന saukary സൗകര്യ soukary സൗകര്യ saamagr സാമഗ്ര saamoohy സാമൂഹ്യ samuday സമുദായ sarkkar സർക്കാര sarkar സർക്കാര niyam നിയമ niyamam നിയമമ niyanthr നിയന്ത്ര niyanthran നിയന്ത്രണ
  kripa കൃപയ krupa കൃപയ kruthy കൃത്യ krithy കൃത്യ parishram പരിശ്രമ parivarthan പരിവർത്തന parimith പരിമിത sampoornn സമ്പൂർണ്ണ sampoorn സമ്പൂർണ്ണ sampath സമ്പത്ത samoo സമൂ samarp സമർപ്പ
`);

/**
 * How endings are typed, and how the letter table must read them. In what comes out a capital is
 * the exact letter: A ാ, O ോ, E േ, N ണ, L ള, R റ, T ട; "u_" is a full ു, where a bare final "u"
 * is the half vowel ("athu" അത്). "Q" stands for the word's STEM, "QK" for one in ക.
 */
const ENDINGS: [RegExp, string][] = [
  [/ey$/, 'e'],
  // plurals and their cases: ചിന്തകൾ, ചിന്തകളെ, ചിന്തകൾക്ക്
  [/(kk?|ng|K)al(?=(?:e|il|ile|ilum|ude|um|kk?u|kk?um|aa?yi|aa?nu|illa|odu?|ode)?$)/, '$1aL'],
  [/([a-zQK])al(?=(?:ude|kku|kkum)$)/, '$1aL'],
  // the cases of words in -am: ജീവിതത്തിൽ, ലോകത്തിന്റെ, ബോധത്തോടെ
  [/([a-z]{2}|[QK])ath(?=(?:il|ile|ilum|ilekku?|ilekkum|inte|inteyum|inu|inum|inaa?l|inaa?yi|e|eyum|odu|odum|ode|odoppam|aa?l|ilninnu|ilaanu|ilanu)$)/, '$1athth'],
  // -unnath-, -njath-, -chath- are "that which": പറയുന്നത്, പറഞ്ഞതിന്റെ
  [/(nn|njnj|nj|ch|ll|yy|tt|nd)athth/, '$1ath'],
  // but not "without" and "must not": ഇല്ലാതെ, ചെയ്യരുത്
  [/aathth(?=e$)/, 'aath'],
  [/(?<!ar)uth(?=(?:u|a|athu|appol|aal|ittu)$)/, 'uthth'],
  // the past: ചോദിച്ചു, കഴിഞ്ഞു
  [/([aiu])ch(?=(?:u|a|athu|athinu|athil|appol|aal|al|ittu|ittum|ittundu|ilaa?|illa|irunnu|irikkunnu|um|o)$)/, '$1chch'],
  [/([aeiou])nj(?=[aeiou])/, '$1njnj'],
  [/(chch|njnj|nn|tt|thth|yth|ndirunn)u$/, '$1u_'],
  // towards: പുറത്തേക്ക്, മുന്നോട്ട്
  [/([a-zQK])ekk(?=u$|um$)/, '$1Ekk'],
  [/(nn|ngng|ng|tt|thth)ott(?=u$|um$)/, '$1Ott'],
  // having: ആരോഗ്യമുള്ള
  [/ulla(?=$|thu$|thaa?nu$|var$|vare$|varude$)/, 'uLLa'],
  // must, may, to: കാണണം, ചെയ്യാം, പഠിക്കാൻ
  [/([a-zQK])anam(?=(?:enkil|ennu|ennundu|aayirunnu)?$)/, '$1aNam'],
  [/(kk|yy|ng|unn)aa?m$/, '$1Am'],
  [/(kk|yy|ng|zhiy|thth|ann|unn|v|r)aa?n(?=(?:um|ulla|aa?yi|aa?nu)?$)/, '$1An'],
  [/(kk|yy|ng)aa?r(?=(?:undu|illa|undaa?yirunnu|udu)$)/, '$1Ar'],
  // is, was, will be: ഇഷ്ടമാണ്, അവനായിരുന്നു
  [/([a-zA-Z])aa?n(?=(?:u|o|enkil|ennu|allo)$)/, '$1AN'],
  [/([a-zQK])ay(?=(?:i|a|um|irunnu|irunna|irikkum|irikkunnu|irikkuka|irikkanam|irikkaNam|irikkumbOL|ittu|ittum|irunnilla|irunnenkil)$)/, '$1Ay'],
  [/([a-zQK])ak(?=(?:kunnu|kunna|kuka|kum|kaNam|kAm|kAn|ki|kiya|kiyathu|kiyittu|unnu|um|uka|unna|aNam)$)/, '$1Ak'],
  // when: പറയുമ്പോൾ, വന്നപ്പോൾ
  [/umb?o(l|zh)/, 'umpO$1'],
  [/appo(l|zh)/, 'appO$1'],
  [/Ol(?=um$|$|ekku$)/, 'OL'],
  // with, and the asking o: സ്നേഹത്തോടെ, വന്നോ
  [/([a-zQK])od(?=(?:e|u|um|eyum)$)/, '$1OT'],
  [/([a-zQK])o$/, '$1O'],
];

/** What no ending settles, anywhere in the word. */
const LETTERS: [RegExp, string][] = [
  [/([hkgmvtp])r[iu](?=(?:sh|th|t|p|d|g)[aeiou])/g, '$1Ri'],
  [/mbh/g, 'Mbh'],
  [/mb/g, 'mp'],
  [/([aeiou])rsh/g, '$1rSh'],
  [/sh(?=[yt])/g, 'Sh'],
  [/([ou])sh(?=[aeiou])/g, '$1Sh'],
  // an o inside a word is mostly long (ലോകം), but short before a doubled or nasal letter (കൊണ്ട്, കൊല്ലം)
  [/([bcdghjklmnprstvyz])o(?!o|u|nd|nn|ll|tt|du|di|ru|zhi|mp|thi|kk)/g, '$1O'],
];

/** The letters a word ends in without a vowel: ഡോക്ടർ. */
const CHILLU: Record<string, string> = { 'ന': 'ൻ', 'ണ': 'ൺ', 'ര': 'ർ', 'ല': 'ൽ', 'ള': 'ൾ' };

/** What the letter table should read for a Malayalam word, and the finished beginning it follows on from. */
export interface MalayalamParts {
  whole?: string;
  stem?: string;
  rest: string;
}

export function malayalamParts(word: string): MalayalamParts {
  // Capitals inside a word are typed on purpose (T ട, N ണ): the word is then read letter by letter.
  if (/[A-Z]/.test(word.slice(1))) return { rest: word };
  const lower = word.toLowerCase();
  const whole = WORDS.get(lower);
  if (whole) return { whole, rest: '' };
  const bare = lower.length > 3 ? STEMS.get(lower) : undefined;
  // The യ that joins an ending on (ജോലി + യ + "il") is not part of the bare word.
  if (bare?.endsWith('യ') && !lower.endsWith('y')) return { whole: bare.slice(0, -1), rest: '' };
  if (bare) return { whole: bare.slice(0, -1) + (CHILLU[bare.slice(-1)] ?? `${bare.slice(-1)}്`), rest: '' };
  let stem: string | undefined;
  let rest = lower;
  for (let n = lower.length; n >= 2; n -= 1) {
    const found = STEMS.get(lower.slice(0, n));
    // Vowels follow a stem: one run on with a consonant is some other word.
    if (found && /^[aeiou]/.test(lower.slice(n))) {
      stem = found;
      rest = lower.slice(n);
      break;
    }
  }
  // A past-tense beginning keeps its u: പറഞ്ഞു, എടുത്തു.
  if (stem && rest === 'u' && /(ഞ്ഞ|ച്ച|ന്ന|ത്ത|ട്ട|ണ്ട)$/.test(stem)) return { stem, rest: 'u_' };
  if (stem) {
    // To do it, and let us: കാണാൻ, പഠിക്കാം.
    if (/(ക്ക|ങ്ങ|യ്യ|ണ|യ|വ|ര|റ|ള)$/.test(stem)) rest = rest.replace(/^an(?=(?:um|ulla|aa?yi|aa?nu)?$)/, 'An');
    if (/(ക്ക|ങ്ങ|യ്യ)$/.test(stem)) rest = rest.replace(/^am$/, 'Am');
    // A stem in ക takes the plural ending too: പക്ഷികൾ.
    rest = `${/ക$/.test(stem) ? 'QK' : 'Q'}${rest}`;
  }
  for (const [typed, read] of ENDINGS) rest = rest.replace(typed, read);
  for (const [typed, read] of LETTERS) rest = rest.replace(typed, read);
  // "aa" typed where an ending makes the a long by itself.
  rest = rest.replace(/aA/g, 'A').replace(/^QK?/, '');
  return { stem, rest };
}
