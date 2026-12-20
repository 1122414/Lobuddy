import { GuideRequestSchema } from '@lobuddy/contracts';

const explicit = /^(?:请|麻烦|能不能|可以)?(?:你)?(?:帮我)?(?:只指路|只给我指路|请指路|指给我看(?:一下)?|(?:给我)?指(?:一下|一指|下)(?:给我看)?|(?:给我)?圈(?:出|起来|一下|下)|只(?:给我)?指位置|带我找到|point (?:out|to)|show me where(?: to click)?)(?:[,:，： ]*)(.*)$/isu;
const where = /^(?:请问|帮我看看|告诉我)?(.{1,56}?(?:按钮|选项卡|工具栏|开关|菜单|图标|输入框|选项))在(?:哪(?:里|儿)?|什么位置)[?。!]*$/iu;

// A small set of named visual controls also has a natural “where do I
// adjust this?” form. General how-to questions stay in conversation.
const adjust = /^(?:请问|帮我看看)?(?:这个|当前)?(?:材质的|图层的|图片的|视频的|音轨的)?(透明度|不透明度|亮度|音量|缩放比例|字号)(?:滑块|参数)?在(?:哪里|哪儿|哪)(?:调节|调整|调|设置|改)(?:呢|啊)?[?。!]*$/u;

// undefined is ordinary conversation. Empty targets mean an explicit guide
// request that cannot be handled safely. It must never fall back to an agent.
export function guideTargets(input:string):string[] | undefined {
  const text = input.trim().normalize('NFKC').replace(/^(?:maki|lobuddy|小伙伴|小助手)[ ,、!]+/iu,'');
  if (/^(?:请|帮我|请帮我)?圈(?:出|一下).{0,10}(?:文中|段落|下文|错别字|重点|图片|图中)/u.test(text)) return;
  const body = (explicit.exec(text) ?? where.exec(text) ?? adjust.exec(text))?.[1];
  if (body === undefined) return;
  if (body.length > 220 || /密码|口令|验证码|密钥|支付|付款|转账|账号|账户|银行卡|登录|授权|密码库|passw(?:or)?d|secret|token|checkout|sign in|https?:|[\p{Cc}\p{Cf}]/iu.test(body)) return [];
  const targets = body.split(/\s*(?:→|->|然后|接着)\s*/u).map(part => {
    const label = (adjust.exec(part.trim())?.[1] ?? part.trim())
      .replace(/(?:的?位置|在哪里|在哪儿|在哪|在哪里呢|,?别点|,?不要点|就好|就行|吧|吗|呢|[?!。])+$/u,'')
      .replace(/(?:按钮|选项卡|图标|输入框|开关|菜单|选项)$/u,'').trim();
    const name = label.replace(/^(?:请|帮我|给我|怎么|如何|我想|先|再|找到|找|打开|点击|点一下|点|当前窗口(?:中|里)?的|这个|那个叫|那个)+/u,'');
    return (name || label).trim().replace(/^[「“『"‘'](.*)[」”』"’']$/u,'$1').trim();
  });
  return GuideRequestSchema.shape.targets.safeParse(targets).data ?? [];
}
