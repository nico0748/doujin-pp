import React from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowLeft, ArrowRight, CalendarCheck, ClipboardList, Download, Map as MapIcon, Navigation, Route, Store, Users, WifiOff,
} from 'lucide-react';

// 巡回ルートまわりの使い方ガイド。準備 → 前日 → 当日 → 終わったら の順に、
// どの画面で何をするかと、ルートがどう決まるか（アルゴリズムの考え方）を説明する。

interface Step {
  icon: React.ReactNode;
  title: string;
  body: React.ReactNode;
  link?: { to: string; label: string };
}

interface Phase {
  key: string;
  label: string;
  when: string;
  steps: Step[];
}

const PHASES: Phase[] = [
  {
    key: 'prepare',
    label: '準備',
    when: '1〜2 週間前',
    steps: [
      {
        icon: <ClipboardList className="w-4 h-4" />,
        title: '回りたいサークルを入れる',
        body: (
          <>
            買い物リストで即売会を作り、サークルを入れます。1 件ずつのほかに、
            <b>まとめて登録</b>（「東7 ポ-12a 夜更かし工房」のような行を貼り付け）、
            <b>Webカタログ</b>のお気に入り CSV、<b>X告知から</b>（参加告知のポストを貼り付け）でも入れられます。
          </>
        ),
        link: { to: '/shopping', label: '買い物リスト' },
      },
      {
        icon: <CalendarCheck className="w-4 h-4" />,
        title: '参加日と重要度を付ける',
        body: (
          <>
            複数日の即売会では「何日目」を、絶対に買いたいサークルには<b>金・銀・銅</b>を付けます。
            ルートの「重要度優先」は金から順に回ります。
          </>
        ),
      },
      {
        icon: <MapIcon className="w-4 h-4" />,
        title: '会場マップを入れて、通路とスペースを読み取る',
        body: (
          <>
            MAP に会場マップの画像か PDF を入れ、地図の上の<b>通路の抽出</b>を開きます。
            通路を 1 か所タップすると、歩ける所・通路の中心線・スペースの区切りを自動で読み取ります。
            違うところは「歩けるに塗る」「歩けないに塗る」で直し、「島に番号」でブロック名と数える向きを決めると、
            スペース番号の分かるサークルに<b>ピンを自動で置けます</b>。どの即売会のマップでも使えます。
          </>
        ),
        link: { to: '/map', label: 'MAP' },
      },
      {
        icon: <Route className="w-4 h-4" />,
        title: '巡回ルートを作る',
        body: (
          <>
            日程を選び、<b>最短</b>・<b>重要度優先</b>・<b>広い通路</b>から方針を選びます。
            スタートとゴールを地図で決め、順番は ↑↓ で入れ替えられます。地図に線が出るほか、
            リストのコピー・CSV・<b>PDF</b>（印刷用）にもできます。
          </>
        ),
        link: { to: '/shopping/route', label: 'ルートを作る' },
      },
      {
        icon: <Users className="w-4 h-4" />,
        title: '仲間と分担する（任意）',
        body: (
          <>
            <b>仲間ボード</b>を作って参加コードを渡すと、誰がどこを買うか・買えた・完売を一緒に見られます。
            自分のリストからサークルを出し、担当を割り振れます。
          </>
        ),
        link: { to: '/shopping/boards', label: '仲間ボード' },
      },
      {
        icon: <Store className="w-4 h-4" />,
        title: 'サークル参加するなら',
        body: (
          <>
            即売会カードの店のアイコンから<b>自分のサークル</b>を登録すると、サークルカット入りの告知画像（1200×675）と
            告知文が作れます。告知文は、見た人が「X告知から」でそのまま買い物リストに入れられる書き方です。
          </>
        ),
      },
    ],
  },
  {
    key: 'eve',
    label: '前日〜当日の朝',
    when: '出かける前',
    steps: [
      {
        icon: <WifiOff className="w-4 h-4" />,
        title: 'オフライン準備をする',
        body: (
          <>
            会場は電波が届きにくいので、買い物リストの上の<b>オフライン準備</b>で「保存」を押しておきます。
            リスト・頒布物・会場マップ・仲間ボード・お品書きの画像が端末に入り、電波がなくても開けます（7 日間）。
            即売会の 2 日前から会期中までは、その日まだ保存していなければカードが知らせます。
          </>
        ),
        link: { to: '/shopping', label: '買い物リスト' },
      },
      {
        icon: <Download className="w-4 h-4" />,
        title: '紙でも持っておく（任意）',
        body: <>ルートの PDF を印刷するか、スマホに保存しておくと、電池が心細いときにも安心です。</>,
      },
    ],
  },
  {
    key: 'day',
    label: '当日',
    when: '会場で',
    steps: [
      {
        icon: <Navigation className="w-4 h-4" />,
        title: 'ナビで回る',
        body: (
          <>
            即売会カードの<b>ナビ</b>で、作ったルートの順に次のサークルを出します。地図には今いる所（前のサークル）から次までの線が出ます。
            「買った」「完売」はオフラインでも記録でき、つながったときに送られます。仲間ボードを使っているなら、ボードの「買えた」「完売」も押しておくと仲間に伝わります。
          </>
        ),
        link: { to: '/shopping', label: '買い物リストからナビへ' },
      },
    ],
  },
  {
    key: 'after',
    label: '終わったら',
    when: '帰ってから',
    steps: [
      {
        icon: <ClipboardList className="w-4 h-4" />,
        title: '買った本を蔵書に入れる',
        body: <>購入済みリストから、買った本をそのまま蔵書に追加できます。仲間ボードで代わりに買ってもらった分は、ボードの「リストに反映」で自分のリストにも付けられます。</>,
        link: { to: '/shopping/purchased', label: '購入済み' },
      },
    ],
  },
];

const HOW_IT_WORKS: { title: string; body: string }[] = [
  { title: '1. 歩ける所を見つける', body: '地図を白黒にし（大津の方法・Sauvola 法）、線で囲まれた小さな領域（机やスペース）を障害物として塗りつぶします。タップした所とつながる空き領域が「歩ける所」です。' },
  { title: '2. 通路を線にする', body: '歩ける所を細線化（Zhang–Suen）して通路の中心線を取り出し、分かれ道をノード、通路をエッジにしたグラフにします。距離変換で各所の通路の幅も測っておきます。' },
  { title: '3. 距離を測る', body: 'サークルの入口（スペースの通路側）をグラフにつなぎ、ダイクストラ法で全サークル間の歩く距離を出します。「広い通路」は狭い区間ほど距離を割増しします。' },
  { title: '4. 回る順番を決める', body: 'スタートから全部を 1 回ずつ通ってゴールへ行く最短の順番（巡回セールスマン問題）を解きます。12 か所までは厳密解（Held–Karp）、それより多いと近似解を 2-opt・Or-opt で磨きます。「重要度優先」は金・銀・銅・無印の順に区切って解きます。' },
  { title: '5. 線を整える', body: '線は縦か横の移動が基本です。斜めの線は、L 字に曲がっても通路からはみ出さなければ L 字に直し、斜めの通路があるときだけ通路に沿って斜めに進みます。' },
];

const RouteGuidePage: React.FC = () => {
  const navigate = useNavigate();
  return (
    <div className="max-w-2xl mx-auto px-4 py-4 pb-24 space-y-5">
      <div className="flex items-center justify-between">
        <button onClick={() => navigate(-1)} className="flex items-center gap-1 text-zinc-400 hover:text-zinc-100">
          <ArrowLeft className="w-4 h-4" /><span className="text-sm">戻る</span>
        </button>
        <h1 className="text-base font-bold text-zinc-100">巡回ガイド</h1>
        <span className="w-12" />
      </div>

      <p className="text-sm text-zinc-400">
        即売会の準備から当日の巡回までを、どの画面で何をするかの順に並べました。上から順にやれば、当日はナビに従って回るだけです。
      </p>

      <nav className="flex flex-wrap gap-1.5" aria-label="目次">
        {PHASES.map(p => (
          <a key={p.key} href={`#guide-${p.key}`} className="px-2.5 py-1 text-xs rounded-full border border-zinc-700 text-zinc-300 hover:text-zinc-100">
            {p.label}
          </a>
        ))}
        <a href="#guide-how" className="px-2.5 py-1 text-xs rounded-full border border-zinc-700 text-zinc-300 hover:text-zinc-100">ルートの決まり方</a>
      </nav>

      {PHASES.map(phase => (
        <section key={phase.key} id={`guide-${phase.key}`} className="scroll-mt-4 space-y-2">
          <div className="flex items-baseline gap-2">
            <h2 className="text-sm font-bold text-zinc-100">{phase.label}</h2>
            <span className="text-xs text-zinc-500">{phase.when}</span>
          </div>
          <ol className="relative border-l border-zinc-800 ml-2 space-y-3">
            {phase.steps.map(step => (
              <li key={step.title} className="ml-5">
                <span className="absolute -left-3 flex items-center justify-center w-6 h-6 rounded-full bg-zinc-900 border border-zinc-700 text-emerald-400">
                  {step.icon}
                </span>
                <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-3 space-y-1.5">
                  <h3 className="text-sm font-semibold text-zinc-100">{step.title}</h3>
                  <p className="text-sm text-zinc-400 leading-relaxed [&_b]:text-zinc-200 [&_b]:font-semibold">{step.body}</p>
                  {step.link && (
                    <Link to={step.link.to} className="inline-flex items-center gap-1 text-xs text-emerald-400 hover:text-emerald-300">
                      {step.link.label}<ArrowRight className="w-3 h-3" />
                    </Link>
                  )}
                </div>
              </li>
            ))}
          </ol>
        </section>
      ))}

      <section id="guide-how" className="scroll-mt-4 space-y-2">
        <h2 className="text-sm font-bold text-zinc-100">ルートの決まり方</h2>
        <p className="text-xs text-zinc-500">会場ごとの決め打ちのデータは使わず、入れた地図の画像から毎回読み取ります。</p>
        <div className="bg-zinc-900 border border-zinc-800 rounded-xl divide-y divide-zinc-800">
          {HOW_IT_WORKS.map(h => (
            <div key={h.title} className="p-3">
              <h3 className="text-sm font-semibold text-zinc-200">{h.title}</h3>
              <p className="text-sm text-zinc-400 leading-relaxed mt-0.5">{h.body}</p>
            </div>
          ))}
        </div>
        <p className="text-xs text-zinc-600">
          読み取りがうまくいかない地図（線がかすれている、通路に文字が多いなど）は、通路の抽出の画面で塗って直してから保存してください。
        </p>
      </section>
    </div>
  );
};

export default RouteGuidePage;
