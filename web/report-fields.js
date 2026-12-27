'use strict'

function viewFields(root, view, tables) {
  const numeric = field => ['number', 'integer'].includes(field.type)
  function render(focus) {
    root.replaceChildren()
    let count = 0
    function add(parent, tag, name) {
      const el = document.createElement(tag)
      if (name) el.textContent = name
      parent.append(el)
      return el
    }
    function action(container, name, change) {
      const button = add(container, 'button', name)
      button.type = 'button'
      button.className = 'link'
      button.onclick = () => {
        change()
        render(button.name)
      }
      button.name = 'control' + count++
    }
    function control(container, title, value, options, update, type = 'text') {
      const label = add(container, 'label', title)
      const input = add(label, options ? 'select' : 'input')
      input.name = 'control' + count++
      if (options) {
        for (const [id, text] of options) input.add(new Option(text, id, false, String(id) === String(value ?? '')))
        input.onchange = () => {
          update(input.value)
          render(input.name)
        }
      } else {
        input.type = type
        input.value = value ?? ''
        input.required = true
        if (type === 'number') input.step = 'any'
        input.oninput = () => update(type === 'number' ? input.valueAsNumber : input.value)
      }
      return input
    }
    function block(title, container = root) {
      const fieldset = add(container, 'fieldset')
      add(fieldset, 'legend', title)
      return fieldset
    }
    const chooseField = (fields, test = () => true) => Object.entries(fields).filter(([, rule]) => test(rule))
      .map(([key, rule]) => [key, key + (rule.unit ? ' (' + rule.unit + ')' : '')])
    function keys(name, title, fields, excluded = []) {
      const container = block(title)
      const selected = view[name] ?? []
      const choices = chooseField(fields).filter(([key]) => !excluded.includes(key) || selected.includes(key))
      const available = choices.filter(([key]) => !selected.includes(key))
      selected.forEach((key, index) => {
        const row = add(container, 'div')
        row.className = 'row'
        control(row, title + ' ' + (index + 1), key, [...available, choices.find(([id]) => id === key)],
          value => selected[index] = value)
        action(row, 'Remove', () => selected.splice(index, 1))
      })
      if (available.length) action(container, '+ Add ' + (name === 'matchBy' ? 'match' : 'group'),
        () => (view[name] ??= []).push(available[0][0]))
    }
    function filters(parent, object, fields, key = 'filters') {
      const box = block(key === 'sequence' ? 'Before pairing' : 'Filters · match all', parent)
      const choices = chooseField(fields)
      for (const [i, filter] of (object[key] ?? []).entries()) {
        const row = add(box, 'div')
        row.className = 'filter'
        const rule = fields[filter.field]
        control(row, 'Field', filter.field, choices, field => object[key][i] = { field, op: 'present' })
        const ops = { present: 'Has value', missing: 'Missing' }
        if (rule.type === 'tags') ops.contains = 'Contains'
        else Object.assign(ops, { eq: 'Equals', ne: 'Does not equal', in: 'One of', notIn: 'None of' })
        if (numeric(rule)) Object.assign(ops, { gt: '>', gte: '≥', lt: '<', lte: '≤' })
        const initial = rule.type === 'boolean' ? true : ''
        control(row, 'Condition', filter.op, Object.entries(ops), op => {
          filter.op = op
          if (['present', 'missing'].includes(op)) delete filter.value
          else filter.value = ['in', 'notIn'].includes(op) ? [initial] : initial
        })
        if ('value' in filter) {
          const multiple = Array.isArray(filter.value)
          const values = multiple ? filter.value : [filter.value]
          const valuesBox = add(row, 'div')
          for (const [j, value] of values.entries()) {
            const item = add(valuesBox, 'div')
            item.className = 'row'
            control(item, 'Value' + (multiple ? ' ' + (j + 1) : ''), value,
              rule.type === 'boolean' ? opts(['true', 'false']) : null, raw => {
                const typed = rule.type === 'boolean' ? raw === 'true' : raw
                if (multiple) values[j] = typed
                else filter.value = typed
              }, numeric(rule) ? 'number' : 'text')
            if (values.length > 1) action(item, 'Remove value', () => values.splice(j, 1))
          }
          if (multiple) action(valuesBox, '+ Add value', () => values.push(initial))
        }
        action(row, 'Remove filter', () => object[key].splice(i, 1))
      }
      if (choices.length) action(box, '+ Add filter', () =>
        (object[key] ??= []).push({ field: choices[0][0], op: 'present' }))
    }
    function comparison(fields) {
      const box = block('Compare fields')
      const choices = chooseField(fields, rule => rule.type !== 'tags')
      const expected = fields[view.expected]
      const actual = fields[view.actual]
      for (const key of ['expected', 'actual']) {
        const title = key === 'actual' ? 'Actual' : view.kind === 'transition' ? 'Previous value' : 'Expected'
        control(box, title, view[key], [['', 'Choose a field'], ...choices], value => {
          view[key] = value
          delete view.tolerance
        }).required = true
      }
      if (expected && actual && numeric(expected) && numeric(actual))
        control(box, 'Tolerance' + (expected.unit ? ' (' + expected.unit + ')' : ''), view.tolerance ?? 0,
          null, value => view.tolerance = value, 'number').min = 0
      if (view.kind === 'transition') action(box, 'Remove comparison', () => {
        for (const key of ['expected', 'actual', 'tolerance']) delete view[key]
      })
    }
    const { kind } = view
    control(root, 'View type', kind, Object.entries(kinds), kind => {
      const { id, title } = view
      for (const key of Object.keys(view)) delete view[key]
      Object.assign(view, { id, title, kind })
    })
    const sources = Object.keys(tables).filter(key => {
      const { fields } = tables[key]
      if (kind === 'evidence') return key === 'evidence'
      if (kind === 'trend' || kind === 'timeline') return fields.at
      if (kind === 'transition') return fields.actor && fields.item
      return true
    })
    const table = view.table ?? sources[0]
    const fields = tables[table].fields
    if (view.sources) {
      for (const [i, source] of view.sources.entries()) {
        const box = block('Source ' + (i + 1))
        control(box, 'Table', source.table, opts(sources), table => view.sources[i] = { table })
        filters(box, source, tables[source.table].fields)
        action(box, 'Remove source', () => {
          view.sources.splice(i, 1)
          if (view.sources.length <= 1) {
            Object.assign(view, view.sources[0] ?? {})
            delete view.sources
          }
        })
      }
      action(root, '+ Add source', () => view.sources.push({ table: sources[0] }))
    } else {
      control(root, 'Table', table, opts(sources), table => {
        for (const key of Object.keys(view)) if (!['title', 'id', 'kind'].includes(key)) delete view[key]
        view.table = table
      })
      if (kind === 'trend') control(root, 'Period', view.period ?? 'day',
        opts(['hour', 'day', 'week', 'month']), period => view.period = period)
      if (['total', 'trend', 'breakdown'].includes(kind)) {
        const aggregates = { sum: 'Sum', average: 'Average', min: 'Minimum', max: 'Maximum', distinct: 'Distinct' }
        if (kind !== 'total') aggregates.count = 'Count'
        const aggregate = view.aggregate ?? (view.measure || kind === 'total' ? 'sum' : 'count')
        control(root, 'Aggregation', aggregate, Object.entries(aggregates), value => {
          view.aggregate = value
          delete view.measure
        })
        if (aggregate !== 'count') {
          const measures = chooseField(fields, f => aggregate === 'distinct' ? f.type !== 'tags' : numeric(f))
          control(root, 'Measure', view.measure, [['', measures.length ? 'Choose a field' : 'No compatible measures'], ...measures],
            value => view.measure = value).required = true
        }
      }
      const available = { ...fields }
      if (kind === 'transition') {
        for (const [name, rule] of Object.entries(fields)) available['previous.' + name] = rule
        control(root, 'Require a change in', view.change, [['', 'Any transition'], ...chooseField(fields)],
          value => value ? view.change = value : delete view.change)
        keys('matchBy', 'Match by actor and item, plus', fields, ['actor', 'item'])
        filters(root, view, fields, 'sequence')
        if (!('expected' in view)) action(root, '+ Compare previous and current', () => view.expected = '')
      }
      if (kind === 'comparison' || 'expected' in view) comparison(fields)
      if (!['timeline', 'evidence'].includes(kind)) keys('groupBy', 'Group by', available)
      filters(root, view, available)
      if (kind === 'count' && !view.groupBy?.length) action(root, '+ Add source', () => {
        view.sources = [{ table, filters: view.filters ?? [] }, { table: sources[0] }]
        for (const key of ['filters', 'groupBy', 'table']) delete view[key]
      })
    }
    if (focus) root.querySelector('[name="' + focus + '"]')?.focus()
  }
  render()
}
