<div dir="rtl">

<div align="center">

# Next AI Draw.io

**ارسم مخططات draw.io وعدّلها بالمحادثة مع الذكاء الاصطناعي.**

[English](../../README.md) | [中文](../cn/README_CN.md) | [日本語](../ja/README_JA.md) | العربية

[![TrendShift](https://trendshift.io/api/badge/repositories/15449)](https://next-ai-drawio.jiang.jp/)

[![License: Apache 2.0](https://img.shields.io/badge/License-Apache%202.0-blue.svg)](https://opensource.org/licenses/Apache-2.0)
[![Sponsor](https://img.shields.io/badge/Sponsor-❤-ea4aaa)](https://github.com/sponsors/DayuanJiang)

[**العرض الحي**](https://next-ai-drawio.jiang.jp/) · [**التوثيق**](https://next-ai-drawio.jiang.jp/en/docs) · [**المعرض**](https://next-ai-drawio.jiang.jp/en/gallery) · [**تطبيق سطح المكتب**](https://github.com/DayuanJiang/next-ai-draw-io/releases) · [**خادم MCP**](https://next-ai-drawio.jiang.jp/en/mcp)

</div>

https://github.com/user-attachments/assets/66b9f12f-219f-4d62-acc0-0725e6850eec

صِف مخططًا في جملة واحدة، فيرسمه الذكاء الاصطناعي على لوحة draw.io حقيقية. عدّله بيدك كأي ملف draw.io، أو حدّد بضعة أشكال وأخبر الذكاء الاصطناعي بما تريد تغييره. كل تغيير يجريه الذكاء الاصطناعي نسخة يمكنك مقارنتها أو استعادتها أو التراجع عنها، وتُصدَّر النتيجة بصيغة <code dir="ltr">.drawio</code> أو <code dir="ltr">.png</code> أو <code dir="ltr">.svg</code>.

يتوفر Next AI Draw.io على شكل تطبيق ويب، وتطبيق سطح مكتب لأنظمة Windows وmacOS وLinux، وخادم MCP لوكلاء الذكاء الاصطناعي (AI agents) مثل Claude Code وCursor وVS Code.

## أبرز الميزات

**الرسم**

-   مخططات البنية (architecture diagrams) والمخططات الانسيابية ومخططات التسلسل وغيرها من جملة واحدة، مع مكتبات أيقونات مدمجة لـ AWS وAzure وGCP وKubernetes
-   يمكن أن تعرض الموصلات (connectors) رسومًا متحركة تُظهر التدفق
-   ارفع لقطة شاشة أو رسمًا تقريبيًا فيعيد الذكاء الاصطناعي رسم ما رفعته؛ وارفع ملفات PDF وMarkdown والشيفرة وغيرها من الملفات النصية لتحصل على مخطط لمحتواها

**التعديل**

-   التعديل بالمحادثة: تظهر التغييرات على اللوحة تباعًا، وتُبرَز الأشكال التي غيّرها الذكاء الاصطناعي للتو
-   السؤال عن جزء محدد: حدّد أشكالًا على اللوحة فيغيّر الذكاء الاصطناعي تلك الأشكال وحدها
-   النُّسَخ والتراجع: يظهر كل تغيير يجريه الذكاء الاصطناعي في بطاقة نسخة مع صورة مصغّرة؛ قارن النسخة باللوحة أو استعدها أو تراجع عنها، كما أن الضغط على Ctrl+Z في اللوحة يلغي تغيير الذكاء الاصطناعي بخطوة واحدة
-   إنه مخطط draw.io عادي: انقر نقرًا مزدوجًا لإعادة التسمية، واسحب، وغيّر التنسيق، واستخدم عدة صفحات، وصدّر بصيغة <code dir="ltr">.drawio</code> أو <code dir="ltr">.png</code> أو <code dir="ltr">.svg</code> أو <code dir="ltr">.drawio.svg</code> في أي وقت

**الاستخدام**

-   24 مزوّدًا للنماذج، منها إعداد مسبق متوافق مع OpenAI لأي عنوان URL آخر؛ أدخل مفتاح API الخاص بك في المتصفح ويبقى على جهازك
-   نماذج الاستدلال (reasoning models) تعرض تفكيرها
-   الوضع الداكن؛ والواجهة متاحة بالإنجليزية والصينية المبسطة والصينية التقليدية واليابانية

### مخططات بنية AWS من النص

صِف نظامك بنص عادي، فيرسم Next AI Draw.io مخطط بنية AWS بأيقونات AWS الرسمية. إنه مجاني ومفتوح المصدر، والنتيجة ملف draw.io عادي يمكنك تعديله بيدك وتصديره بصيغة <code dir="ltr">.drawio</code> أو <code dir="ltr">.png</code> أو <code dir="ltr">.svg</code>. ويستطيع Next AI Draw.io أيضًا إعادة رسم لقطة شاشة أو ملف PDF، ويقرأ عبر خادم MCP ملفات Terraform أو CDK أو CloudFormation الخاصة بك ويرسم ما تعرّفه. راجع [مخططات بنية AWS من النص](https://next-ai-drawio.jiang.jp/en/docs/aws-architecture) (بالإنجليزية).

## أمثلة

<div align="center">
<table width="100%">
  <tr>
    <td width="50%" valign="top">
      <strong>تطبيق ويب عالي الإتاحة على AWS</strong><br />
      <p><strong>الموجّه (prompt):</strong> Draw an AWS architecture for a highly available web app across two Availability Zones with AWS icons: Route 53, CloudFront with AWS WAF, an Application Load Balancer, ECS Fargate services in private subnets, Aurora PostgreSQL with a writer and a reader, ElastiCache for Redis, S3 for static assets, NAT gateways, and CloudWatch for monitoring.</p>
      <p><strong>النموذج:</strong> Claude Opus 5.5، في Claude Code مع خادم MCP</p>
      <img src="../../public/gallery/aws-ha.svg" alt="تطبيق ويب عالي الإتاحة على AWS" width="400" />
    </td>
    <td width="50%" valign="top">
      <strong>نشر متجر إلكتروني على Kubernetes</strong><br />
      <p><strong>الموجّه (prompt):</strong> Draw a Kubernetes deployment for a web shop: an ingress, web and API deployments with their services and pods, a Redis StatefulSet with a persistent volume, a ConfigMap, a Secret, and an autoscaler on the API.</p>
      <p><strong>النموذج:</strong> Claude Opus 5.5، في Claude Code مع خادم MCP</p>
      <img src="../../public/gallery/kubernetes.svg" alt="نشر متجر إلكتروني على Kubernetes" width="400" />
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <strong>مخطط كيانات وعلاقات (ER) لمتجر إلكتروني</strong><br />
      <p><strong>الموجّه (prompt):</strong> Draw an ER diagram for an online shop: customers, addresses, orders, order items, products, categories and payments, with primary and foreign keys and the cardinality of each relationship.</p>
      <p><strong>النموذج:</strong> Claude Opus 5.5، في Claude Code مع خادم MCP</p>
      <img src="../../public/gallery/er-shop.svg" alt="مخطط كيانات وعلاقات لمتجر إلكتروني" width="400" />
    </td>
    <td width="50%" valign="top">
      <strong>مخطط BPMN لمعالجة طلب استرداد النفقات</strong><br />
      <p><strong>الموجّه (prompt):</strong> Draw a BPMN process for an expense claim: an employee submits it, the manager approves or rejects it, finance checks the receipts and pays, and the claim goes back to the employee when receipts are missing.</p>
      <p><strong>النموذج:</strong> Claude Opus 5.5، في Claude Code مع خادم MCP</p>
      <img src="../../public/gallery/bpmn-expense.svg" alt="مخطط BPMN لمعالجة طلب استرداد النفقات" width="400" />
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <strong>بنية Transformer مع موصلات متحركة</strong><br />
      <p><strong>الموجّه (prompt):</strong> Give me an animated connector diagram of transformer's architecture.</p>
      <p><strong>النموذج:</strong> Claude Opus 5.5، في Claude Code مع خادم MCP</p>
      <img src="../../public/gallery/transformer.svg" alt="بنية Transformer مع موصلات متحركة" width="400" />
    </td>
    <td width="50%" valign="top">
      <strong>خريطة رحلة العميل في تطبيق مصرفي</strong><br />
      <p><strong>الموجّه (prompt):</strong> Draw a customer journey map for a mobile banking app across five stages (discover, sign up, first payment, everyday use, get help), with the customer's actions, touchpoints, feelings and pain points in each stage, and an opportunity for each pain point.</p>
      <p><strong>النموذج:</strong> Claude Opus 5.5، في Claude Code مع خادم MCP</p>
      <img src="../../public/gallery/journey-map.svg" alt="خريطة رحلة العميل في تطبيق مصرفي" width="400" />
    </td>
  </tr>
</table>
</div>

تجد أمثلة أخرى، لكل منها موجّهه ونموذجه، في **[المعرض](https://next-ai-drawio.jiang.jp/en/gallery)**.

## طرق الاستخدام

### العرض الحي على الإنترنت

افتح [next-ai-drawio.jiang.jp](https://next-ai-drawio.jiang.jp/)، ولا حاجة إلى تثبيت أي شيء. للعرض حدّ استخدام؛ انقر أيقونة الإعدادات في لوحة المحادثة وأدخل مزوّدك ومفتاح API الخاص بك لإلغاء هذا الحد. يبقى المفتاح في متصفحك ولا يُرسَل إلى الخادم ليُخزَّن.

### تطبيق سطح المكتب

نزّل برنامج التثبيت لنظام Windows أو macOS أو Linux من [صفحة الإصدارات](https://github.com/DayuanJiang/next-ai-draw-io/releases).

### داخل وكيل الذكاء الاصطناعي لديك (MCP)

https://github.com/user-attachments/assets/6f53a67b-ab21-4113-9fee-7fb32f9de678

عبر MCP ‏(Model Context Protocol، البروتوكول الذي يستخدمه وكلاء الذكاء الاصطناعي لاستدعاء أدوات خارجية)، يستطيع Claude Desktop وCursor وVS Code وغيرها رسم مخططات draw.io مباشرة. أضف ما يلي إلى إعدادات MCP في التطبيق العميل (client) الذي تستخدمه:

```json
{
  "mcpServers": {
    "drawio": {
      "command": "npx",
      "args": ["@next-ai-drawio/mcp-server@latest"]
    }
  }
}
```

في VS Code أو Cursor تكفي نقرة واحدة لإضافته: [![Install in VS Code](https://img.shields.io/badge/VS_Code-Install_Server-0098FF?style=flat-square)](https://insiders.vscode.dev/redirect?url=vscode%3Amcp%2Finstall%3F%257B%2522name%2522%253A%2522drawio%2522%252C%2522command%2522%253A%2522npx%2522%252C%2522args%2522%253A%255B%2522%2540next-ai-drawio%252Fmcp-server%2540latest%2522%255D%257D) [![Add to Cursor](https://img.shields.io/badge/Cursor-Add_Server-000000?style=flat-square)](https://cursor.com/en/install-mcp?name=drawio&config=eyJjb21tYW5kIjoibnB4IiwiYXJncyI6WyJAbmV4dC1haS1kcmF3aW8vbWNwLXNlcnZlckBsYXRlc3QiXX0%3D)

وفي Claude Code يكفي أمر واحد (الخيار <code dir="ltr">--scope user</code> يجعله متاحًا في كل مشروع):

```bash
claude mcp add --scope user drawio -- npx @next-ai-drawio/mcp-server@latest
```

وهو متوفر أيضًا على هيئة إضافة (plugin) في سوق إضافات مجتمع Claude Code ‏(Claude Code 2.1.275 أو أحدث):

<div dir="ltr">

```text
/plugin install next-ai-drawio --marketplace anthropics/claude-plugins-community
```

</div>

ثم اطلب من الذكاء الاصطناعي «مخططًا انسيابيًا لمصادقة المستخدم يشمل تسجيل الدخول والمصادقة متعددة العوامل (MFA) وإدارة الجلسات»، فيظهر المخطط في متصفحك وهو يُرسَم. يضم خادم MCP معظم ميزات الرسم في تطبيق الويب:

-   قواعد الرسم ومكتبات الأيقونات (AWS وAzure وGCP وKubernetes وغيرها) واللوحة، وكلها هي نفسها التي في تطبيق الويب: تُحاط تغييرات الذكاء الاصطناعي بإطار، وضغطة Ctrl+Z واحدة تلغيها، ويقرأ الذكاء الاصطناعي الأشكال التي تحددها
-   أداة لالتقاط الشاشة، فينظر الذكاء الاصطناعي إلى المخطط كما يظهر فعلًا ويصلحه
-   سجل النُّسَخ، وعدة صفحات، والتصدير بصيغة <code dir="ltr">.drawio</code> أو <code dir="ltr">.png</code> أو <code dir="ltr">.svg</code> أو <code dir="ltr">.drawio.svg</code>، والحفظ التلقائي في <code dir="ltr">~/.next-ai-drawio/</code>؛ ومحرر draw.io مضمَّن في الحزمة، لذا تعمل المعاينة دون اتصال بالإنترنت

في [صفحة خادم MCP](https://next-ai-drawio.jiang.jp/en/mcp) تجد طريقة الإعداد لـ Codex وVS Code وCursor وغيرها من التطبيقات، وكل أدواته، ومقارنته بخوادم MCP الأخرى الخاصة بـ draw.io.

### لماذا يتفوق Next AI Draw.io على خادم MCP الرسمي من draw.io

إذا كنت تواصل تعديل المخطط بعد أن يرسمه الذكاء الاصطناعي، فاستخدم Next AI Draw.io. أنت والذكاء الاصطناعي تتشاركان لوحة واحدة، فيرى الذكاء الاصطناعي ما تحدده وما تغيّره.

| ما تفعله | خادم MCP والإضافة الرسميان من draw.io | Next AI Draw.io |
|---|---|---|
| تحدد شكلين وتقول «اجعل هذين باللون الأحمر» | لا يعرف الذكاء الاصطناعي أي شكلين تقصد | **يغيّر الذكاء الاصطناعي هذين الشكلين** |
| تغيّر المخطط بيدك | لا يرى الذكاء الاصطناعي التغيير إلا بعد أن تحفظ المخطط في ملف | **يقرأ الذكاء الاصطناعي اللوحة قبل أن يعدّل** |
| تريد معرفة ما غيّره الذكاء الاصطناعي | لا يظهر ذلك على المخطط | **يُحاط التغيير بإطار** |
| تريد التراجع عن تغيير أجراه الذكاء الاصطناعي | اطلب من الذكاء الاصطناعي تغييره من جديد | **اضغط Ctrl+Z** |
| تريد مشاهدة الذكاء الاصطناعي وهو يرسم | يُفتح المخطط بعد اكتمال رسمه | **تشاهده وهو يُرسَم** |

### مقارنة بالذكاء الاصطناعي المدمج في draw.io

لدى draw.io أداة Generate خاصة به (Arrange > Insert > Generate). تعمل داخل draw.io بنموذج مستضاف مجاني أو بمفتاح API الخاص بك، ويمكنها تغيير مخطط أو صفحة أو جزء محدد ترفقه بمحادثتها. أما Next AI Draw.io فيرسل اللوحة الحالية، بما فيها تعديلاتك اليدوية، مع كل رسالة، ويحوّل كل تغيير يجريه الذكاء الاصطناعي إلى نسخة يمكنك مقارنتها أو استعادتها، ويعمل مع 24 مزوّدًا، بما فيها النماذج المحلية عبر Ollama، على موقع العرض أو في تطبيق سطح المكتب أو على خادمك الخاص.

## الاستضافة الذاتية

### التشغيل محليًا

```bash
git clone https://github.com/DayuanJiang/next-ai-draw-io
cd next-ai-draw-io
npm install
cp env.example .env.local   # أضف مزوّدك ومفتاح API، وراجع «النماذج والمزوّدون» أدناه
npm run dev
```

افتح [http://localhost:6002](http://localhost:6002).

### النشر بنقرة واحدة

| المنصة | الطريقة |
| --- | --- |
| Tencent EdgeOne Pages | [![Deploy to EdgeOne Pages](https://cdnstatic.tencentcs.com/edgeone/pages/deploy.svg)](https://edgeone.ai/pages/new?repository-url=https%3A%2F%2Fgithub.com%2FDayuanJiang%2Fnext-ai-draw-io) والنشر هناك يمنحك أيضًا [حصة يومية مجانية لنماذج DeepSeek](https://pages.edgeone.ai/document/edge-ai) |
| Vercel | [![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2FDayuanJiang%2Fnext-ai-draw-io) اضبط في لوحة تحكم Vercel متغيرات البيئة نفسها الموجودة في ملف <code dir="ltr">.env.local</code> |
| Cloudflare Workers | [دليل النشر على Cloudflare](../en/cloudflare-deploy.md) (بالإنجليزية) |
| Docker | [دليل Docker](../en/docker.md) (بالإنجليزية) |
| دون اتصال أو على شبكة داخلية | [النشر دون اتصال](../en/offline-deployment.md) (بالإنجليزية) |

### النماذج والمزوّدون

يدعم المشروع 24 مزوّدًا: AWS Bedrock (الافتراضي)، وOpenAI، وAnthropic، وGoogle AI، وGoogle Vertex AI، وAzure OpenAI، وOllama، وOpenRouter، وAIHubMix، وDeepSeek، وSiliconFlow، وSGLang، وVercel AI Gateway، وTencent EdgeOne، وByteDance Doubao، وModelScope، وZhipu GLM، وQwen، وQiniu، وKimi، وMiniMax، وNovita، وXiaomi MiMo، وإعدادًا مسبقًا متوافقًا مع OpenAI لأي عنوان URL آخر (vLLM أو LM Studio أو بوابة). تجد متغيرات البيئة والملاحظات الخاصة بكل مزوّد في [دليل إعداد المزوّدين](../en/ai-providers.md) (بالإنجليزية).

**أي نموذج تختار**: المهمة إنتاج نص طويل بصيغة صارمة (draw.io XML)، فاختر نموذجًا قويًا؛ فالنماذج الصغيرة تميل إلى إنتاج مخططات معطوبة.

**عدة نماذج ولوحة الإدارة**: اكتب عدة معرّفات نماذج في <code dir="ltr">AI_MODEL</code> مفصولة بفواصل، أو اضبط نماذج من عدة مزوّدين عبر متغير البيئة <code dir="ltr">AI_MODELS_CONFIG</code> أو ملف <code dir="ltr">ai-models.json</code>، فيستطيع كل مستخدم استعمالها دون مفتاح خاص به. اضبط <code dir="ltr">ADMIN_PASSWORD</code> وافتح <code dir="ltr">/admin</code> لإدارة النماذج ورموز الوصول وخيارات تفعيل الميزات وتعطيلها وقابلية المراقبة (observability) والحصص من صفحة ويب؛ راجع [دليل لوحة الإدارة](../en/admin-panel.md) (بالإنجليزية).

## الدعم

-   الأسئلة والأفكار: افتح [مسألة (issue) على GitHub](https://github.com/DayuanJiang/next-ai-draw-io/issues) أو راسلني على me[at]jiang.jp
-   المشكلات الشائعة: [الأسئلة الشائعة](../en/FAQ.md) (بالإنجليزية)
-   إن كان المشروع مفيدًا لك، ففكّر في [رعايته](https://github.com/sponsors/DayuanJiang) لتساعد على إبقاء موقع العرض قيد التشغيل

<div align="center">

[![Star History Chart](https://api.star-history.com/svg?repos=DayuanJiang/next-ai-draw-io&type=date&legend=top-left)](https://www.star-history.com/#DayuanJiang/next-ai-draw-io&type=date&legend=top-left)

</div>

</div>
