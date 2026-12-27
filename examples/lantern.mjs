export default {
  id: 'lantern',
  name: 'Lantern Cinema',
  kind: 'media',
  training: {
    play: 'start a film new screening movie premiere',
    resume: 'finish a film continue a story resume watching',
    download: 'save a video offline on the train',
    follow: 'follow a series and hear about releases',
    like: 'like a film add to favorites',
    browse: 'browse the archive discover new stories',
    chat: 'ask questions talk in chat',
    share: 'recommend a film to my friends share a link',
    save: 'save a title for later'
  },
  plan: {
    title: 'The winter film club',
    scenario: {
      players: [
        {
          id: 'v01',
          role: 'viewer',
          name: 'Jo Vale',
          persona: 'commuter',
          goal: 'Finish a film on the train and continue at home.',
          devices: ['iPhone', 'Web', 'Apple TV'],
          interests: ['astronomy']
        },
        {
          id: 'v02',
          role: 'viewer',
          name: 'Niko Glen',
          persona: 'collector',
          goal: 'Follow a series and hear about new screenings.',
          devices: ['Android', 'Android TV'],
          interests: ['craft', 'astronomy']
        },
        {
          id: 'v03',
          role: 'viewer',
          name: 'Ada Key',
          persona: 'host',
          goal: 'Recommend a film to my friends.',
          devices: ['Web'],
          interests: ['gardens']
        },
        {
          id: 'v04',
          role: 'viewer',
          name: 'Ren Pike',
          persona: 'explorer',
          goal: 'Browse the archive on weekends.',
          devices: ['Roku'],
          interests: ['craft']
        },
        {
          id: 'a01',
          role: 'admin',
          name: 'Max Heath',
          persona: 'programmer',
          goal: 'Open the winter festival.',
          devices: ['Web'],
          interests: ['cinema']
        }
      ],
      routines: {
        commuter: { chance: 0.65, hour: 8, focus: 'resume', budget: 720 },
        collector: { chance: 0.42, hour: 20, focus: 'follow', budget: 910 },
        host: { chance: 0.55, hour: 17, focus: 'share', budget: 480 },
        explorer: { chance: 0.08, weekendChance: 0.95, hour: 15, focus: 'browse', budget: 1800 }
      },
      initialConfig: { accent: '#1d4055', font: 'Serif', chat: true, sharing: true, downloads: true },
      catalog: [
        {
          id: 'orbit',
          title: 'Inside the observatory',
          series: 'Sky notes',
          topic: 'astronomy',
          duration: 7200,
          available: true
        },
        {
          id: 'clay',
          title: 'Firing the kiln',
          series: 'By hand',
          topic: 'craft',
          duration: 2100,
          available: true
        },
        {
          id: 'oak',
          title: 'The oak in winter',
          series: 'A year outside',
          topic: 'gardens',
          duration: 1850,
          available: true
        },
        {
          id: 'comet',
          title: 'On a clear night',
          series: 'Sky notes',
          topic: 'astronomy',
          duration: 1560,
          available: false
        }
      ],
      editorial: [
        { day: 8, player: 'a01', kind: 'publish', content: 'comet', reason: 'Festival opening' },
        {
          day: 10,
          player: 'a01',
          kind: 'theme',
          key: 'accent',
          value: '#984321',
          reason: 'Use the festival color'
        },
        {
          day: 17,
          player: 'a01',
          kind: 'feature',
          key: 'chat',
          value: false,
          reason: 'The live discussions have ended'
        }
      ]
    },
    choices: [
      { day: 1, player: 'v01', device: 'iPhone', action: 'download', title: 'orbit', sessionEnd: 'keep' },
      { day: 2, player: 'v01', device: 'iPhone', action: 'offline', title: 'orbit', seconds: 100 },
      {
        day: 3,
        player: 'v01',
        device: 'Web',
        action: 'play',
        title: 'orbit',
        seconds: 300,
        sessionEnd: 'keep'
      },
      { day: 4, player: 'v01', device: 'iPhone', action: 'resume', title: 'orbit', seconds: 90 },
      { day: 5, player: 'v01', device: 'Apple TV', action: 'resume', title: 'orbit', seconds: 450 }
    ],
    goals: [
      { title: 'Jo watches without a connection', player: 'v01', kind: 'offline' },
      { title: 'Jo continues across devices', player: 'v01', kind: 'handoff', min: 2 },
      { title: 'The festival opens', player: 'a01', kind: 'publish' }
    ],
    checkpoints: [
      { title: 'Inspect the first resume', player: 'v01', kind: 'resume', format: 'video' },
      { title: 'Check the festival color', kind: 'theme', format: 'screenshot' }
    ]
  }
}
