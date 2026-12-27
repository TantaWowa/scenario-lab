export default {
  id: 'workshop',
  name: 'Open Workshop',
  actions: {
    book: { label: 'Bookings', text: 'Booked a pottery class', why: 'Reserve a place at the next class' },
    attend: { label: 'Classes', text: 'Checked in to class', why: 'Attend a pottery class' },
    invite: { label: 'Invitations', text: 'Sent an invitation', why: 'Invite a friend to join' }
  },
  available(state, day) {
    const booked = state.book > (state.attend ?? 0)
    return booked && state.book < day ? { attend: 4, invite: 1 } : { book: 3, invite: 1 }
  },
  primary: ['attend', 'Classes'],
  plan: {
    scenario: {
      players: [
        {
          id: 'v01',
          role: 'viewer',
          name: 'Ali Rose',
          persona: 'regular',
          devices: ['Web', 'Android'],
          interests: ['pottery'],
          goal: 'Attend a pottery class'
        }
      ],
      routines: { regular: { chance: 0.5, hour: 17, focus: 'attend', budget: 60 } }
    },
    choices: [
      { day: 1, player: 'v01', action: 'book' },
      { day: 6, player: 'v01', attendance: 'rest' }
    ],
    goals: [{ title: 'Use a booking', kind: 'attend' }]
  }
}
