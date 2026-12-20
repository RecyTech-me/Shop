function csvFile(name, rows) {
  const escape = (v) => {
    let value = String(v ?? '')
    if (/^[\s\p{Cc}\p{Cf}]*[=+@-]/u.test(value)) value = "'" + value
    return '"' + value.replaceAll('"', '""') + '"'
  }
  const url = URL.createObjectURL(
    new Blob(['\uFEFF', rows.map((row) => row.map(escape).join(';')).join('\r\n')], {
      type: 'text/csv;charset=utf-8',
    }),
  )
  const a = document.createElement('a')
  a.href = url
  a.download = name + '-' + todayCH() + '.csv'
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 10000)
}
