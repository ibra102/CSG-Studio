export function interpretDesignRequest(message: string) {
  const command = message.trim()

  if (command.toLowerCase() === 'describe my box') {
    return { status: 'received', action: 'describeBox' }
  }

  if (/^set box width\b/i.test(command)) {
    const match = /^set box width to (\d+(?:\.\d+)?|\.\d+) mm$/i.exec(command)
    const width = match ? Number(match[1]) : NaN
    if (!Number.isFinite(width) || width <= 0) {
      return { status: 'received', hint: 'Use a positive width, for example: Set box width to 80 mm.' }
    }
    return { status: 'received', action: 'setBoxWidth', width }
  }

  return { status: 'received' }
}
