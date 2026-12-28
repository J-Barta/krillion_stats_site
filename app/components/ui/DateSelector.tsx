"use client"

import * as React from "react"
import { Card, CardContent } from "./card"
import { Calendar } from "./calendar"

const dateKey = (value: Date) =>
  `${value.getFullYear()}-${value.getMonth()}-${value.getDate()}`

export function DateSelector({availableDates, date, changeDate}: 
  {
    availableDates?: Date[], 
    date: Date | undefined, 
    changeDate: (date: Date | undefined) => void
  }) {
  // const [date, setDate] = React.useState<Date | undefined>(new Date())
  const availableDateKeys = React.useMemo(
    () =>
      new Set(
        (availableDates ?? [])
          .filter((value) => !Number.isNaN(value.getTime()))
          .map(dateKey),
      ),
    [availableDates],
  )

  const booked = React.useCallback(
    (value: Date) =>
      availableDates !== undefined &&
      availableDateKeys.size > 0 &&
      !availableDateKeys.has(dateKey(value)),
    [availableDates, availableDateKeys],
  )

  return (
    <Card className="mx-auto w-fit p-0 m-0">
      <CardContent className="p-0">
        <Calendar
          mode="single"
          defaultMonth={date}
          selected={date}
          onSelect={changeDate}
          disabled={booked}
          modifiers={{
            booked,
          }}
          modifiersClassNames={{
            booked: "[&>button]:line-through opacity-100",
          }}
        />
      </CardContent>
    </Card>
  )
}
