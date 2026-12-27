export default {
  id: 'atlas',
  name: 'Pocket Atlas',
  profile: ['level', 'Course level'],
  actions: {
    lesson: { label: 'Lessons', text: 'Completed a short lesson', why: 'Learn the next set of map symbols' },
    journal: { label: 'Notes', text: 'Added a field note', why: 'Record an observation on a walk' },
    quiz: { label: 'Quizzes', text: 'Took a weekly quiz', why: 'Review the week’s map symbols' }
  },
  available(state, day) {
    return state.lesson && day % 7 === 0 ? { quiz: 5, lesson: 1, journal: 1 } : { lesson: 3, journal: 2 }
  },
  plan: {
    scenario: {
      players: [
        {
          id: 'v01',
          role: 'viewer',
          name: 'Lee Rill',
          level: 'Beginner',
          persona: 'student',
          devices: ['iPhone'],
          interests: ['maps'],
          goal: 'Learn map symbols'
        }
      ],
      routines: { student: { chance: 0.73, hour: 9, focus: 'lesson', budget: 120 } }
    },
    choices: [
      { day: 1, player: 'v01', action: 'lesson' },
      { day: 7, player: 'v01', action: 'quiz' }
    ],
    goals: [{ title: 'Take a quiz', kind: 'quiz' }]
  }
}
