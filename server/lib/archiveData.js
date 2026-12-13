/*
 * The archive spec as data, copied from ILP Archive Namer (data/*.json):
 * channel codes (Appendix 1), department codes, language codes (ISO 639-2/B),
 * NAS destinations (Appendix 2) and the archive folder template. When the
 * rules change there, copy them here again.
 */

export const ARCHIVE_DATA = {
 "channels": [
  {
   "code": "SGYT",
   "prefix_literal": "SGYT",
   "name": "Sadhguru YT Channel",
   "platform": "YT",
   "url": "https://www.youtube.com/user/sadhguru",
   "category": "dubbed_yt"
  },
  {
   "code": "SGTA",
   "prefix_literal": "SGTA",
   "name": "Sadhguru Tamil Channel",
   "platform": "YT",
   "url": "https://www.youtube.com/@SadhguruTamil",
   "category": "dubbed_yt"
  },
  {
   "code": "IFCYT",
   "prefix_literal": "IFCYT",
   "name": "Isha Foundation YT Channel",
   "platform": "YT",
   "url": "https://www.youtube.com/user/ishafoundation",
   "category": "dubbed_yt"
  },
  {
   "code": "IEC",
   "prefix_literal": "IECYT",
   "name": "Inner Engineering",
   "platform": "YT",
   "url": "https://www.youtube.com/user/IshaInnerEngineering",
   "category": "other_channel_yt"
  },
  {
   "code": "IUC",
   "prefix_literal": "IUCYT",
   "name": "Isha USA YT channel",
   "platform": "YT",
   "url": "https://www.youtube.com/channel/UC0_PjDd7_yRKJfUFR-Dgw7w",
   "category": "other_channel_yt"
  },
  {
   "code": "SGL",
   "prefix_literal": "SGLYT",
   "name": "Unlisted videos on SGC",
   "platform": "YT",
   "url": null,
   "category": "unlisted_yt"
  },
  {
   "code": "IFV",
   "prefix_literal": "IFVYT",
   "name": "IshaFoundationVideo",
   "platform": "YT",
   "url": "https://www.youtube.com/channel/UCuJBybFoZA84_PEBOcc_xYg",
   "category": "other_channel_yt"
  },
  {
   "code": "SOI",
   "prefix_literal": "SOIYT",
   "name": "Sounds of Isha",
   "platform": "YT",
   "url": "https://www.youtube.com/user/soundsofisha",
   "category": "other_channel_yt"
  },
  {
   "code": "SGIG",
   "prefix_literal": "SGIG",
   "name": "Sadhguru Instagram",
   "platform": "IG",
   "url": "https://www.instagram.com/sadhguru/",
   "category": "instagram"
  },
  {
   "code": "IFIG",
   "prefix_literal": "IFIG",
   "name": "Isha Foundation Instagram",
   "platform": "IG",
   "url": "https://www.instagram.com/ishafoundation/",
   "category": "instagram"
  },
  {
   "code": "ISWIG",
   "prefix_literal": "ISWIG",
   "name": "Isha Sacred Walks Instagram",
   "platform": "IG",
   "url": "https://www.instagram.com/ishasacredwalks/",
   "category": "instagram"
  },
  {
   "code": "SGTW",
   "prefix_literal": "SGTW",
   "name": "Twitter Sadhguru",
   "platform": "TW",
   "url": "https://twitter.com/sadhgurujv",
   "category": "other_channel_yt"
  },
  {
   "code": "IFTW",
   "prefix_literal": "IFTW",
   "name": "Twitter Isha Foundation",
   "platform": "TW",
   "url": "https://twitter.com/ishafoundation",
   "category": "other_channel_yt"
  },
  {
   "code": "SGFB",
   "prefix_literal": "SGFB",
   "name": "Facebook Sadhguru",
   "platform": "FB",
   "url": "https://www.facebook.com/sadhguru/",
   "category": "other_channel_yt"
  },
  {
   "code": "IFFB",
   "prefix_literal": "IFFB",
   "name": "Facebook Isha Foundation",
   "platform": "FB",
   "url": "https://www.facebook.com/ishafoundation/",
   "category": "other_channel_yt"
  }
 ],
 "departments": [
  {
   "code": "ADI",
   "name": "AdiYogi"
  },
  {
   "code": "ASH",
   "name": "AshramAdministration"
  },
  {
   "code": "APG",
   "name": "AshramPrograms"
  },
  {
   "code": "IPA",
   "name": "AshramPrograms (alt code)"
  },
  {
   "code": "CAC",
   "name": "CauveryCalling"
  },
  {
   "code": "DLS",
   "name": "DhyanalingaShrine"
  },
  {
   "code": "DFF",
   "name": "DigitalForestFlowerMagazine"
  },
  {
   "code": "EMD",
   "name": "eMedia"
  },
  {
   "code": "EPB",
   "name": "EnglishPublications"
  },
  {
   "code": "EVE",
   "name": "Events"
  },
  {
   "code": "FIN",
   "name": "Finance"
  },
  {
   "code": "GLP",
   "name": "GlobalLanguagePublications"
  },
  {
   "code": "HYS",
   "name": "HathaYogaSchool"
  },
  {
   "code": "HPS",
   "name": "HumanPossibilities"
  },
  {
   "code": "ILP",
   "name": "IndianLanguagePublications"
  },
  {
   "code": "IEP",
   "name": "InnerEngineeringProgram"
  },
  {
   "code": "BIK",
   "name": "IshaBhiksha"
  },
  {
   "code": "EDU",
   "name": "IshaEducation"
  },
  {
   "code": "III",
   "name": "IshaInstituteOfInner-Sciences"
  },
  {
   "code": "KRI",
   "name": "IshaKriya"
  },
  {
   "code": "LIF",
   "name": "IshaLife"
  },
  {
   "code": "OUT",
   "name": "IshaOutreach"
  },
  {
   "code": "PUB",
   "name": "IshaPublishing"
  },
  {
   "code": "ISW",
   "name": "IshaSacredWalks"
  },
  {
   "code": "COM",
   "name": "IYCCommunications"
  },
  {
   "code": "LBS",
   "name": "LingaBhairaviShrine"
  },
  {
   "code": "MAM",
   "name": "OfMotorbikesAndAMystic"
  },
  {
   "code": "PGH",
   "name": "ProjectGreenHands"
  },
  {
   "code": "PBL",
   "name": "Publicity"
  },
  {
   "code": "RFR",
   "name": "RallyForRivers"
  },
  {
   "code": "SPD",
   "name": "SadhanaPadha"
  },
  {
   "code": "SGX",
   "name": "SadhguruExclusive"
  },
  {
   "code": "APP",
   "name": "SadhguruMobileApp"
  },
  {
   "code": "SHV",
   "name": "Shivanga"
  },
  {
   "code": "SOI",
   "name": "SoundsOfIsha"
  },
  {
   "code": "TPB",
   "name": "TamilPublications"
  },
  {
   "code": "VPB",
   "name": "VideoPublications"
  },
  {
   "code": "VTN",
   "name": "VideoThumbnail"
  },
  {
   "code": "VCD",
   "name": "VolunteersCoordination"
  },
  {
   "code": "IPC",
   "name": "IPC (seen in spec example IPC_How-To-Meditate_Tel_03-Oct-2022; not present in the code screenshot - confirm with Archives)"
  }
 ],
 "languages": [
  {
   "code": "asm",
   "name": "Assamese"
  },
  {
   "code": "ben",
   "name": "Bengali"
  },
  {
   "code": "brx",
   "name": "Bodo"
  },
  {
   "code": "doi",
   "name": "Dogri"
  },
  {
   "code": "guj",
   "name": "Gujarati"
  },
  {
   "code": "hin",
   "name": "Hindi"
  },
  {
   "code": "kan",
   "name": "Kannada"
  },
  {
   "code": "kas",
   "name": "Kashmiri"
  },
  {
   "code": "kok",
   "name": "Konkani"
  },
  {
   "code": "mai",
   "name": "Maithili"
  },
  {
   "code": "mal",
   "name": "Malayalam"
  },
  {
   "code": "mni",
   "name": "Manipuri (Meitei)"
  },
  {
   "code": "mar",
   "name": "Marathi"
  },
  {
   "code": "nep",
   "name": "Nepali"
  },
  {
   "code": "ori",
   "name": "Odia (Oriya)"
  },
  {
   "code": "pan",
   "name": "Punjabi"
  },
  {
   "code": "san",
   "name": "Sanskrit"
  },
  {
   "code": "sat",
   "name": "Santali"
  },
  {
   "code": "snd",
   "name": "Sindhi"
  },
  {
   "code": "tam",
   "name": "Tamil"
  },
  {
   "code": "tel",
   "name": "Telugu"
  },
  {
   "code": "urd",
   "name": "Urdu"
  },
  {
   "code": "awa",
   "name": "Awadhi"
  },
  {
   "code": "bhb",
   "name": "Bhili"
  },
  {
   "code": "bho",
   "name": "Bhojpuri"
  },
  {
   "code": "bra",
   "name": "Braj"
  },
  {
   "code": "hne",
   "name": "Chhattisgarhi"
  },
  {
   "code": "gbm",
   "name": "Garhwali"
  },
  {
   "code": "grt",
   "name": "Garo"
  },
  {
   "code": "gon",
   "name": "Gondi"
  },
  {
   "code": "bgc",
   "name": "Haryanvi"
  },
  {
   "code": "kha",
   "name": "Khasi"
  },
  {
   "code": "kfa",
   "name": "Kodava"
  },
  {
   "code": "kfy",
   "name": "Kumaoni"
  },
  {
   "code": "kru",
   "name": "Kurukh"
  },
  {
   "code": "lbj",
   "name": "Ladakhi"
  },
  {
   "code": "mag",
   "name": "Magahi"
  },
  {
   "code": "mwr",
   "name": "Marwari"
  },
  {
   "code": "lus",
   "name": "Mizo (Lushai)"
  },
  {
   "code": "raj",
   "name": "Rajasthani"
  },
  {
   "code": "tcy",
   "name": "Tulu"
  },
  {
   "code": "eng",
   "name": "English"
  }
 ],
 "nas": {
  "dubbed_yt": {
   "path": "ILP NAS Drive/video-edit-tr-pub",
   "label": "Public videos"
  },
  "other_channel_yt": {
   "path": "ILP NAS Drive/video-edit-tr-pub",
   "label": "Public videos"
  },
  "unlisted_yt": {
   "path": "ILP NAS Drive/video-edit-tr-priv1",
   "label": "Program content / unlisted"
  },
  "department": {
   "path": "ILP NAS Drive/video-edit-tr-priv1",
   "label": "Program content"
  },
  "sg_exclusive": {
   "path": "ILP NAS Drive/video-edit-tr-priv1",
   "label": "Program content"
  },
  "instagram": {
   "path": "ILP NAS Drive/video-edit-tr-pub",
   "label": "Public videos"
  },
  "satsang": {
   "path": "ILP NAS Drive/video-edit-tr-priv1",
   "label": "Satsang videos"
  },
  "dept_backup": {
   "path": "ILP NAS Drive/dept-ilp",
   "label": "Department backup"
  }
 },
 "template": [
  {
   "name": "Video Output",
   "mandatory": true,
   "note": "Final published MP4 - MUST exist"
  },
  {
   "name": "Audio Output",
   "mandatory": false,
   "note": "Dubbing tracks, WAV 24bit 48kHz mono"
  },
  {
   "name": "Audio Project",
   "mandatory": false,
   "note": "DAW session files"
  },
  {
   "name": "Video Project",
   "mandatory": false,
   "note": "Editor project files"
  },
  {
   "name": "SRT_Transcript",
   "mandatory": false,
   "note": "SRT + bilingual script"
  },
  {
   "name": "Common files",
   "mandatory": false,
   "note": "Shared assets"
  },
  {
   "name": "Fonts",
   "mandatory": false,
   "note": "Fonts used in the edit"
  }
 ]
};
