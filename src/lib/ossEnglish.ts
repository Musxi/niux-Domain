import type { OssProjectView } from './server/ossStore';

type Copy = Pick<OssProjectView, 'desc' | 'headline' | 'lead' | 'view' | 'needs'>;
const english: Record<string, Copy> = {
  immich: {
    desc: 'Back up phone photos to your own NAS',
    headline: 'Bring your existing photo archive and phone backups together',
    lead: 'Immich backs up photos and videos from your phone to your server. Browse a timeline, search by face and share albums with family from the web or mobile app.',
    view: 'Start with an external library for existing photos. Enable phone backups once you have checked the import, and keep a separate offline backup.',
    needs: 'Plan persistent storage for photos and the database. Check the installation requirements for the current stable release.',
  },
  kuma: {
    desc: 'Monitor uptime and publish a status page',
    headline: 'See when a service goes down and when it recovers',
    lead: 'Uptime Kuma checks your endpoints on a schedule, sends alerts and publishes the monitors you choose on a status page.',
    view: 'Run the monitor on a separate host so it can alert you even if the application server fails.',
    needs: 'Use an always-on host and persistent storage. Keep the administration panel private.',
  },
  coolify: {
    desc: 'Deploy apps and databases to your own server',
    headline: 'Manage deployments from a single dashboard',
    lead: 'Connect a repository, configure the build and run your application alongside databases and other services on servers you control.',
    view: 'Plan backups and upgrades before moving production workloads onto your server.',
    needs: 'Check the system requirements for your Linux server and follow the installation guide.',
  },
  ollama: {
    desc: 'Run language models on your computer',
    headline: 'Try a model locally and call it from your apps',
    lead: 'Ollama downloads and runs models through a command line interface and exposes a local API for applications.',
    view: 'Local inference suits private or offline experiments. For a permanent service, check compute costs, licensing and maintenance.',
    needs: 'Check download size, RAM, video memory and license terms for each model.',
  },
  chat: {
    desc: 'Build an AI chat page on Cloudflare Workers',
    headline: 'Connect a chat interface to Workers AI',
    lead: 'This starter connects a browser chat interface to a Worker that sends prompts to a model and returns replies.',
    view: 'Test one complete conversation with the template before changing the interface or model.',
    needs: 'Enable Workers AI on your own account. Model usage can incur charges even during local development.',
  },
  portfolio: {
    desc: 'Publish a portfolio and blog together',
    headline: 'Start a personal site with a Next.js template',
    lead: 'Import the Vercel starter and use the same site for project pages and articles.',
    view: 'Write three case studies first. Let their structure guide your design choices.',
    needs: 'Import into your own Vercel account. Replace the author, posts and site URL, then check account usage.',
  },
  phonon: {
    desc: 'Preview speech synthesis before running it offline',
    headline: 'Try a voice in the browser and run the model on a CPU',
    lead: 'Listen to a sample in the web demo, then download the weights for your language and run ptts locally.',
    view: 'Test your own script and check the licenses for the engine and the weights separately.',
    needs: 'No dedicated GPU is required. The code uses MIT or Apache 2.0. The linked 40M model is CC BY-NC 4.0 for noncommercial use.',
  },
  kitesurf: {
    desc: 'Let AI agents read pages with a browser engine',
    headline: 'Test browser-based page extraction for an agent',
    lead: 'Run Kitesurf locally or on Workers to give an agent access to page content through a browser engine.',
    view: 'Try your target sites locally before estimating Workers usage.',
    needs: 'Apache 2.0. Deployment to your Cloudflare account requires a paid Workers plan.',
  },
  d1: {
    desc: 'Query a D1 database from a Worker',
    headline: 'Connect a Worker to a database binding',
    lead: 'Follow a request from the Worker handler to a D1 query and back to the response.',
    view: 'Use the template to trace how Cloudflare connects application code with stored data.',
    needs: 'Create a D1 database and verify bindings and initialization. Reads, writes and storage count toward your own account.',
  },
  infire: {
    desc: 'Explore how a Rust inference engine splits work across GPUs',
    headline: 'Study multi-GPU inference in Rust',
    lead: 'This reference implementation shows how a model workload can be distributed across several GPUs.',
    view: 'Read the code for inference design. For a website chat interface, start with LLM Chat.',
    needs: 'Requires compatible GPUs and model weights. There is no Workers deployment template.',
  },
};

const tags = new Map(Object.entries({
  官方模板: 'Official template', 本机: 'Local', 本机开发: 'Local development',
  '本机 CPU': 'Local CPU', 浏览器: 'Browser', 服务器: 'Server', 需付费计划: 'Paid plan required', 研究参考: 'Research',
}));

export function englishProject(p: OssProjectView): OssProjectView {
  const copy = Object.hasOwn(english, p.slug) && english[p.slug];
  if (!copy) return p;
  return { ...p, ...copy, action: 'Deployment options', tags: p.tags.map(t => tags.get(t) || t) };
}
