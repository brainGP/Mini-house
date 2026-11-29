'use client';
import {Wifi,Smartphone,Headphones,Laptop,Tv,Mouse,Box,MoveHorizontal,Cable,Power,Wind,Phone} from 'lucide-react';
import {Dialog} from './ui/primitives';
const sources=[
 ['WHO — Electromagnetic Fields','https://www.who.int/news-room/questions-and-answers/item/radiation-electromagnetic-fields'],
 ['WHO — Wireless Technologies and Health','https://www.who.int/teams/environment-climate-change-and-health/radiation-and-health/non-ionizing/wireless'],
 ['ICNIRP — RF EMF Guidelines 2020','https://www.icnirp.org/en/activities/news/news-article/rf-guidelines-2020-published.html'],
 ['AD8317 — Datasheet','https://www.analog.com/media/en/technical-documentation/data-sheets/AD8317.pdf'],
];
export default function RFInfoDialog({open,onOpenChange}){
  return <Dialog open={open} onOpenChange={onOpenChange} title="RF хэмжилт" description="RF долгион, гэрийн төхөөрөмжүүд ба хэмжилтийн утга">
    <section className="rf-reading-note"><strong>Энэ төхөөрөмж нь эмнэлгийн болон мэргэжлийн RF exposure хэмжигч биш. Эрүүл мэндийн эрсдэлийг оношлохгүй.</strong></section>
    <section className="rf-guide-section"><h3>RF долгион гэж юу вэ?</h3><p>RF буюу Radio Frequency нь радио давтамжийн цахилгаан соронзон долгион. Wi-Fi, Bluetooth, гар утас, радио холбоонд ашиглана. 2.4 GHz зурвасыг Wi-Fi, Bluetooth, nRF24L01 зэрэг төхөөрөмж ашигладаг.</p><p>RF нь ионжуулагч бус цацраг. Рентген, гамма цацраг шиг атомыг ионжуулах энерги байхгүй. <a href={sources[0][1]} target="_blank" rel="noreferrer">[1]</a></p></section>
    <section className="rf-guide-section"><h3>Хүний биед үзүүлэх нөлөө</h3><p>RF нь хүний биетэй харилцан үйлчилнэ. Өндөр эрчимтэй өртөлт эдийг халааж, маш өндөр түвшинд түлэгдэлт, эдийн гэмтэл үүсгэж болно. Биологийн хариу урвал болгон эрүүл мэндэд хортой нөлөө гэсэн үг биш. <a href={sources[0][1]} target="_blank" rel="noreferrer">[1]</a> <a href={sources[2][1]} target="_blank" rel="noreferrer">[3]</a></p><p>Өдөр тутмын Wi-Fi, утасгүй сүлжээний бага түвшний өртөлтөөс сөрөг нөлөө үүсдэг нь одоогийн нотолгоогоор батлагдаагүй. Урт хугацааны нөлөөний судалгаа үргэлжилж байна. Энэ нь бүх нөхцөлд эрсдэл тэг гэсэн баталгаа биш. <a href={sources[1][1]} target="_blank" rel="noreferrer">[2]</a></p></section>
    <section className="rf-guide-section"><h3>Гэрт хаанаас үүсдэг вэ?</h3><div className="rf-room" role="img" aria-label="Гэрийн RF эх үүсвэрүүд: зочны өрөөнд router, Smart TV; ширээнд laptop, wireless mouse болон keyboard; зөөврийн гар утас, Bluetooth чихэвч; гал тогоонд microwave."><div className="rf-room-area"><small>ЗОЧНЫ ӨРӨӨ</small><span><Wifi/>Wi-Fi router</span><span><Tv/>Smart TV</span></div><div className="rf-room-area"><small>АЖЛЫН ШИРЭЭ</small><span><Laptop/>Laptop</span><span><Mouse/>Wireless mouse / keyboard</span></div><div className="rf-room-area"><small>ЗӨӨВРИЙН</small><span><Smartphone/>Гар утас</span><span><Headphones/>Bluetooth чихэвч</span></div><div className="rf-room-area"><small>ГАЛ ТОГОО</small><span><Box/>Microwave oven</span><p>Бүрэн бүтэн төхөөрөмжийг зааврын дагуу ашиглана.</p></div></div><p>Microwave нь доторх хүнсийг халаахад RF энерги ашигладаг. Хэвийн, стандартын дагуу хэрэглээг аюултай гэж энд үнэлэхгүй. <a href={sources[0][1]} target="_blank" rel="noreferrer">[1]</a></p></section>
    <section className="rf-guide-section"><h3>Манай хэмжилт юуг харуулдаг вэ?</h3><p><b>Орчны RF signal-ийн харьцангуй өөрчлөлтийг харуулсан туршилтын хэмжилт.</b> AD8317 нь RF энергийн өөрчлөлтийг хүчдэлээр илэрхийлж, 2.4 GHz орчмын дохиог мэдэрч чадна. Яг аль төхөөрөмжөөс ирснийг ялгахгүй; spectrum analyzer биш. <a href={sources[3][1]} target="_blank" rel="noreferrer">[4]</a></p><p>Графикийн mV, baseline-оос хүний биед шингэсэн энерги, SAR, W/m² эсвэл эрүүл мэндийн эрсдэлийг шууд тооцохгүй. Нэг voltage утгыг “аюултай” эсвэл “аюулгүй” гэж дүгнэхгүй. Калибровктой dBm ч эрүүл мэндийн онош биш.</p></section>
    <section className="rf-guide-section"><h3>Өртөлтийг багасгах энгийн сонголтууд</h3><p>Эдгээр нь хүсвэл хэрэгжүүлэх сонголт. Өдөр тутмын Wi-Fi хэрэглээнээс айх шаардлагатай гэсэн санаа биш.</p><div className="rf-tip-grid">{[
      [Wifi,'Router-ийг ор, толгойн дэргэд шууд байрлуулахгүй байх.'],
      [MoveHorizontal,'Шаардлагагүй үед утасгүй төхөөрөмжөөс бага зэрэг зай барих.'],
      [Cable,'Боломжтой үед компьютерээ Ethernet кабелиар холбох.'],
      [Phone,'Удаан ярихдаа speaker эсвэл чихэвч ашиглаж болно.'],
      [Power,'Ашиглахгүй төхөөрөмжөө хүсвэл унтраах.'],
      [Wind,'Router-ийг агааржуулалттай, тохиромжтой газар байрлуулах.'],
      [Box,'Microwave болон бусад төхөөрөмжийг үйлдвэрлэгчийн заавраар ашиглах.'],
    ].map(([Icon,text])=><div key={text}><Icon size={19}/><span>{text}</span></div>)}</div></section>
    <section className="rf-guide-section rf-sources"><h3>Эх сурвалж</h3>{sources.map(([label,url],i)=><a key={url} href={url} target="_blank" rel="noreferrer">{i+1}. {label} ↗</a>)}</section>
  </Dialog>;
}
