import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "~/components/ui/card";
import { Label } from "~/components/ui/label";
import { useEffect, useState } from "react";
import { DateSelector } from "~/components/ui/DateSelector";
import { Combobox, ComboboxChip, ComboboxChips, ComboboxChipsInput, ComboboxEmpty, ComboboxInput, ComboboxItem, ComboboxList, ComboboxValue, useComboboxAnchor } from "~/components/ui/combobox";
import { ComboboxContent } from "~/components/ui/combobox";
import { ChartContainer, ChartTooltip, ChartTooltipContent } from "~/components/ui/chart";
import { CartesianGrid, Legend, Scatter, ScatterChart, Tooltip, XAxis, YAxis } from "recharts";
import { scaleSequential } from "d3-scale";
import { interpolateWarm } from 'd3-scale-chromatic';
import React from "react";
import { ButtonGroup } from "~/components/ui/button-group";
import { Slider } from "~/components/ui/slider";


type DataManifest = {
  date: string,
  folders: {
    name: string
    files: string[]
    finalCounts: number[]
  }[]
}

type Prompt = {
  prompt: string;
  timestamps: number[];
  answers: {
    answer: string;
    frequencies: number[];
  }[];
  timestampTotals: number[];
}

// Format back to readable date for timestamps
const formatDateToHours = (unixTime: number) => {
  const date = new Date(unixTime)
  return `${date.getUTCHours().toString().padStart(2, "0")}:${date
    .getUTCMinutes()
    .toString()
    .padStart(2, "0")}:${date.getUTCSeconds().toString().padStart(2, "0")}`
};

// Format timestamps using their UTC date components so local browser timezones cannot shift the day.
const formatDateToDay = (unixTime: number) => {
  const date = new Date(unixTime)
  const month = (date.getUTCMonth() + 1).toString().padStart(2, "0")
  const day = date.getUTCDate().toString().padStart(2, "0")
  return `${month}-${day}-${date.getUTCFullYear()}`
};

function formatDateFull(date: Date | undefined) {
  const parts = new Intl.DateTimeFormat("en-US", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
  }).formatToParts(date);

  const map = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  
  return `${map.month}/${map.day}/${map.year} - ${map.hour}:${map.minute}:${map.second} ${map.dayPeriod}`;
}

const compactFormatter = new Intl.NumberFormat('en-US', {
  notation: 'compact',
  compactDisplay: 'short', // Uses 'K', 'M', 'B' instead of 'thousand', 'million'
  maximumFractionDigits: 2, // Adjust decimal places as needed (e.g., 1.5K vs 2K)
});

export function formatCompactNumber(number: number): string {
  return compactFormatter.format(number);
}

async function fetchPromptCSV(url: string, index: number): Promise<Prompt> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`HTTP error: ${response.status}`);
  }

  const text = await response.text();
  const lines = text.trim().split(/\r?\n/);
  const headers = lines[0].split(',').map((h) => h.trim());

  const timestamps = headers.slice(3).map((line) => new Date(line.trim()).getTime());

  let prompt = lines[1].split(',')[1].trim();

  if (prompt.length == 0) {
    prompt = `Prompt ${index}`
  }

  const answers = lines.slice(2).map((line) => {
    const splitLine = line.split(',');

    const answer = splitLine[0].trim();

    const frequencies = splitLine.slice(3).map((freqStr) => {
      let freq = parseInt(freqStr.trim(), 10)

      if (isNaN(freq)) {
        freq = 0
      }

      return freq
    });


    return { answer, frequencies }
  });

  answers.sort((a, b) => { return b.frequencies[b.frequencies.length - 1] - a.frequencies[a.frequencies.length - 1] });

  answers.forEach((e, index) => {answers[index].answer = `${index+1}. ${answers[index].answer}`})

  let timestampAnswers: number[] = []

  for (let i = 0; i < timestamps.length; i++) {
    const totalAtTimestamp = answers.reduce((sum: number, answer) => {
      return sum + (answer.frequencies[i] || 0)
    }, 0)

    timestampAnswers.push(totalAtTimestamp)
  }

  return { prompt, timestamps, answers, timestampTotals: timestampAnswers };

}

export default function Home() {
  const [folders, setFolders] = useState<string[]>([])
  const [dataDate, setDataDate] = useState<Date>()
  const [date, setDate] = useState<Date | undefined>(new Date())

  const promptColors = scaleSequential<string>(interpolateWarm).domain([0, 7]);

  const [totalPlayersData, setTotalPlayersData] = useState<{ name: string, color: string, data: { x: number, y: number }[] }[]>([])
  const [totalPlayersChart, setTotalPlayersChart] = useState<{ name: string, color: string, data: { x: number, y: number }[] }[]>([])
  const [activeOverallIds, setActiveOverallIds] = useState<number[]>([7])
  const [activeDateRange, setActiveDateRange] = useState<number[]>([])

  const [minDate, setMinDate] = useState<number>(-1)
  const [maxDate, setMaxDate] = useState<number>(-1)

  const [prompts, setPrompts] = useState<Prompt[]>([])

  const [selectedPrompt, setSelectedPrompt] = useState<Prompt | null>(null)
  const [promptChartData, setPromptChartData] = useState<{ name: string, color: string, data: { x: number, y: number }[] }[]>([])
  const [allPromptsTotalData, setAllPromptsTotalData] = useState<{ name: string, color: string, data: { x: number, y: number }[] }[]>([])
  const [activeAnswers, setActiveAnswers] = useState<string[]>([])


  const anchor = useComboboxAnchor()


  // Load all avilable data
  useEffect(() => {
    const manifestUrl = `${import.meta.env.BASE_URL}data/manifest.json`

    fetch(manifestUrl)
      .then((response) => {
        if (!response.ok) {
          throw new Error(`Could not load ${manifestUrl}: ${response.status}`)
        }
        return response.json() as Promise<DataManifest>
      })
      .then((manifest) => {
        setFolders(manifest.folders.map((folder) => folder.name))
        setDataDate(new Date(manifest.date))

        // console.log(manifest.date)

        // console.log(formatDateFull(new Date(manifest.date)))

        //Populate overall player count for all days
        manifest.folders.sort((a, b) => Date.parse(a.name) - Date.parse(b.name))

        const dates = manifest.folders.map(folder => Date.parse(folder.name))

        setMinDate(dates[0])
        setMaxDate(dates[dates.length - 1])
        
        setActiveDateRange([dates[0], dates[dates.length - 1]])

        // console.log(dates[0], dates[dates.length -1])

        const promptCounts: number[][] = Array.from({ length: 7 }, () => [])

        manifest.folders.forEach(e => {
          e.finalCounts.forEach((count, index) => promptCounts[index].push(count))
        })

        const meanCounts: number[] = []

        for (let i = 0; i < promptCounts[0].length; i++) {

          let dayTotal = 0

          for (let x = 0; x < 7; x++) {
            dayTotal += promptCounts[x][i]
          }

          meanCounts.push(dayTotal / 7)
        }

        const playerData = []

        promptCounts.forEach((counts, index) => {

          playerData.push(
            {
              name: `Prompt ${index + 1}`,
              color: promptColors(index),
              data: counts.map((val, i) => {
                return { x: dates[i], y: val }
              })
            }

          )
        })

        playerData.push(
          {
            name: `Average`,
            color: promptColors(7),
            data: meanCounts.map((val, i) => {
              return { x: dates[i], y: val }
            })
          }

        )

        setTotalPlayersData(playerData);

      })
      .catch((error) => console.error(error))
  }, [])

  useEffect(() => {
    const filteredData = structuredClone(totalPlayersData.filter((val, i) => activeOverallIds.includes(i)))

    filteredData.forEach((e) => e.data = e.data.filter((el) => el.x >= activeDateRange[0] && el.x <= activeDateRange[1]))

    setTotalPlayersChart(filteredData)

  }, [activeOverallIds, totalPlayersData, activeDateRange])

  const handleDateChange = (date: Date | undefined) => {
    setDate(date)

    setSelectedPrompt(null)
    setActiveAnswers([])
  }

  // Load CSVs for the chosen date
  useEffect(() => {
    const loadDateData = async () => {
      //Load the data for the selected date
      if (date) {
        const folderName = `${date.getFullYear()}-${(date.getMonth() + 1).toString().padStart(2, "0")}-${date.getDate().toString().padStart(2, "0")}`
        // Load data for the selected date
        const dataUrlBase = `${import.meta.env.BASE_URL}data/${folderName}/`

        let promptsData: Prompt[] = []

        for (let i = 1; i <= 7; i++) {
          const dataUrl = `${dataUrlBase}p${i}.csv`
          const promptData = await fetchPromptCSV(dataUrl, i)


          promptsData.push(promptData)
        }

        setPrompts(promptsData)

        setAllPromptsTotalData(promptsData.map((prompt, index) => {

          let data = prompt.timestamps.map((timestamp, index) => {
            return {
              x: timestamp,
              y: prompt.timestampTotals[index] || 0
            }
          });

          return { name: `${index + 1}: ${prompt.prompt}`, color: promptColors(index), data: data }
        }))
      }
    }

    loadDateData().catch((error) => console.error(error))

  }, [date])

  useEffect(() => {

    //Load the chart data for the selected prompt
    if (selectedPrompt) {

      const answerColors = scaleSequential<string>(interpolateWarm).domain([0, selectedPrompt.answers.length - 1]);

      const chartData = selectedPrompt.answers.map((answer, index) => {

        const data = answer.frequencies.map((frequency, index) => {
          return {
            x: selectedPrompt.timestamps[index],
            y: (frequency / (selectedPrompt.timestampTotals[index] || 1)) * 100
          }
        })

        return { name: answer.answer, color: answerColors(index), data: data }
      })

      setPromptChartData(chartData)

    }

  }, [selectedPrompt]);

  useEffect(() => {

    //Update the colors for each active answer in the chart data

    const numAnswers = activeAnswers.length

    const activeAnswerColors = scaleSequential<string>(interpolateWarm).domain([0, numAnswers - 1]);

    setPromptChartData((prevChartData) => {
      return prevChartData.map((series, index) => {
        if (activeAnswers.includes(series.name)) {
          const activeIndex = activeAnswers.indexOf(series.name)
          return {
            ...series,
            color: activeAnswerColors(activeIndex)
          }
        } else {
          return series
        }
      })
    })
  }, [activeAnswers]);

  const setTopActiveAnswers = (count: number) => {
    if (selectedPrompt) {
      setActiveAnswers(selectedPrompt.answers.slice(0, count).map((answer) => answer.answer))
    }
  }

  return (
    <div>

      <h1 className="flex justify-center text-4xl m-4">Krillion Stats Viewer</h1>
      <p className="flex justify-center text-sm text-muted-foreground m-4">Data last updated: {formatDateFull(dataDate)}</p>


      <Card className="m-4">
        <CardHeader>
          <CardTitle>Krillion Players Per Day</CardTitle>
          <CardDescription className="flex items-center">
            Show average responses per day or answers per prompt per day:
            <span className="w-4" />
            <ButtonGroup>
              <Button variant="outline" onClick={() => setActiveOverallIds([7])}>Average</Button>
              <Button variant="outline" onClick={() => setActiveOverallIds([0, 1, 2, 3, 4, 5, 6])}>By Prompts</Button>
              <Button variant="outline" onClick={() => setActiveOverallIds([0, 1, 2, 3, 4, 5, 6, 7])}>Both</Button>
            </ButtonGroup>
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ChartContainer config={{}}>
            <ScatterChart margin={{ top: 20, right: 20, bottom: 35, left: 20 }}>
              <CartesianGrid strokeDasharray="3 3" />

              <XAxis
                type="number"
                dataKey="x"
                name="Date"
                domain={["auto", "auto"]}
                tickFormatter={formatDateToDay}
                label={{
                  value: "Date (MM-DD-YYYY)",
                  position: "bottom",
                  offset: 15
                }}
              />

              <YAxis
                type="number"
                dataKey="y"
                name="Value"
                label={{
                  value: "Total Responses",
                  angle: -90,
                  position: 'insideLeft',
                  style: { textAnchor: 'middle' },
                }}
                tickFormatter={formatCompactNumber}
              />

              {totalPlayersChart.map((series) => (
                <Scatter
                  key={series.name}
                  name={series.name}
                  data={series.data}
                  fill={series.color}
                  line
                />
              ))}

              <Legend position="right" />

              <ChartTooltip content={
                <ChartTooltipContent
                  hideLabel
                  formatter={(value, name, item) => {
                    // `item.payload` holds the full data object for the hovered point
                    const point = item.payload

                    return (
                      <div className="flex w-full items-center justify-between gap-4">
                        <span className="text-muted-foreground">{name}</span>
                        <span className="font-mono font-medium tabular-nums">
                          {name === "Date"
                            ? formatDateToDay(Number(value))
                            : `${formatCompactNumber(value as number)}`}
                        </span>
                      </div>
                    )
                  }}
                />
              } />
            </ScatterChart>
          </ChartContainer>

          <div className="flex flex-col items-center m-4">
            <Label id="date-label" className="mb-10">Select Date Range to Show</Label>
            <Slider
              defaultValue={[25, 50]}
              min={minDate}
              max={maxDate}
              step={1000*60*60*24}
              className="w-full"
              value={activeDateRange}
              onValueChange={(val) => {setActiveDateRange(val as number[])}}
              aria-labelledby="date-label"
              thumbLabels={[formatDateToDay(activeDateRange[0]), formatDateToDay(activeDateRange[1])]}
            >
            </Slider>
            <div className="flex w-full justify-between">
              <p>{formatDateToDay(minDate)}</p>
              <p>{formatDateToDay(maxDate)}</p>
            </div>            
          </div>

        </CardContent>
      </Card>

      <Card className="m-4">
        <CardHeader>
          <CardTitle>Stats by Day</CardTitle>
          <CardDescription>Choose a specific day to analyze</CardDescription>
        </CardHeader>
        <CardContent className="flex justify-between ">
          <DateSelector
            availableDates={folders.map((folder) => {
              const [year, month, day] = folder.split("-").map(Number)
              return new Date(year, month - 1, day)
            })}

            date={date}
            changeDate={handleDateChange}
          />

          <div>
            <p><b>Selected Date:</b> {date?.toDateString()}</p>

            <span className="m-4"/>

            <p><b>Active Prompt</b></p>
            <Combobox
              items={prompts.map(e => e.prompt)}
              onValueChange={(value) => {
                const selected = prompts.find(e => e.prompt === value)
                setSelectedPrompt(selected ?? null)
              }}
              value={selectedPrompt?.prompt}
            >
              <ComboboxInput placeholder="Select a prompt" disabled={prompts.length === 0}
              />
              <ComboboxContent>
                <ComboboxEmpty>No items found.</ComboboxEmpty>
                <ComboboxList>
                  {(item) => (
                    <ComboboxItem key={item} value={item}>
                      {item}
                    </ComboboxItem>
                  )}
                </ComboboxList>
              </ComboboxContent>
            </Combobox>
          </div>

          <div className="flex flex-col justify-between items-center">
            <div>
              <p><b>Active Answers</b></p>

              <Combobox
                multiple
                autoHighlight
                items={selectedPrompt?.answers.map(e => e.answer) ?? []}
                defaultValue={[]}
                value={activeAnswers}
                onValueChange={setActiveAnswers}
                disabled={selectedPrompt == null}
              >
                <ComboboxChips ref={anchor} className="w-full max-w-xs">
                  <ComboboxValue>
                    {(values) => (
                      <React.Fragment>
                        {values.map((value: string) => (
                          <ComboboxChip key={value}>{value}</ComboboxChip>
                        ))}
                        <ComboboxChipsInput />
                      </React.Fragment>
                    )}
                  </ComboboxValue>
                </ComboboxChips>
                <ComboboxContent anchor={anchor}>
                  <ComboboxEmpty>No items found.</ComboboxEmpty>
                  <ComboboxList>
                    {(item) => (
                      <ComboboxItem key={item} value={item}>
                        {item}
                      </ComboboxItem>
                    )}
                  </ComboboxList>
                </ComboboxContent>
              </Combobox>
            </div>

            <ButtonGroup >
              <Button variant="outline" disabled={selectedPrompt === null} onClick={() => setTopActiveAnswers(3)}>Top 3</Button>
              <Button variant="outline" disabled={selectedPrompt === null} onClick={() => setTopActiveAnswers(5)}>Top 5</Button>
              <Button variant="outline" disabled={selectedPrompt === null} onClick={() => setTopActiveAnswers(10)}>Top 10</Button>
            </ButtonGroup>
          </div>

        </CardContent>
      </Card>
      
      <Card className="m-4">
        <CardHeader>
          <CardTitle>{selectedPrompt ? `Answer Frequency for: ${selectedPrompt?.prompt}`: "Answer Frequency"}</CardTitle>
          <CardDescription className="flex items-center">Answer frequency as a percent of answers vs. time</CardDescription>
        </CardHeader>
        <CardContent>
          <ChartContainer config={{}}>
            <ScatterChart margin={{ top: 20, right: 20, bottom: 20, left: 20 }}>
              <CartesianGrid strokeDasharray="3 3" />

              {/* 3. Set type="number", domain to auto-fit data, and apply tickFormatter */}
              <XAxis
                type="number"
                dataKey="x"
                name="Date"
                domain={["auto", "auto"]}
                tickFormatter={formatDateToHours}
              />

              <YAxis
                type="number"
                dataKey="y"
                name="Value"
                label={{
                  value: "Answer Frequency (%)",
                  angle: -90,
                  position: 'insideLeft',
                  style: { textAnchor: 'middle' },
                }}
                tickFormatter={formatCompactNumber}
              />

              {promptChartData.filter((series) => activeAnswers.includes(series.name)).map((series) => (
                <Scatter
                  key={series.name}
                  name={series.name}
                  data={series.data}
                  fill={series.color}
                  line
                />
              ))}

              <Legend 
                position="right" 
                itemSorter={(item) =>{
                  const valueString = item.value as string

                  return Number(valueString.split('.')[0])
                }}
              />

              <ChartTooltip content={
                <ChartTooltipContent
                  hideLabel
                  formatter={(value, name, item) => {
                    // `item.payload` holds the full data object for the hovered point
                    const point = item.payload

                    return (
                      <div className="flex w-full items-center justify-between gap-4">
                        <span className="text-muted-foreground">{name}</span>
                        <span className="font-mono font-medium tabular-nums">
                          {name === "Date"
                            ? formatDateToHours(Number(value))
                            : `${Number(value).toFixed(2)}%`}
                        </span>
                      </div>
                    )
                  }}
                />
              } />
            </ScatterChart>
          </ChartContainer>
        </CardContent>
      </Card>
      
      <Card className="m-4">
        <CardHeader>
          <CardTitle>{date ? `Responses over Time for ${date?.toDateString()}`: "Responses over Time"}</CardTitle>
          <CardDescription className="flex items-center">Number of responses for each prompt vs. time</CardDescription>
        </CardHeader>
        <CardContent>
          
          <ChartContainer config={{}}>

            <ScatterChart margin={{ top: 20, right: 20, bottom: 20, left: 20 }}>
              <CartesianGrid strokeDasharray="3 3" />

              {/* Define dataKeys on the axes so every <Scatter> knows which fields to read */}
              <XAxis
                type="number"
                dataKey="x"
                name="Date"
                domain={["auto", "auto"]}
                tickFormatter={formatDateToHours}
              />
              <YAxis
                type="number"
                dataKey="y"
                name="Value"
                label={{
                  value: "Total Responses",
                  angle: -90,
                  position: 'insideLeft',
                  style: { textAnchor: 'middle' },
                }}
                tickFormatter={formatCompactNumber}
              />

              <Legend align="right" verticalAlign="middle" layout="vertical" width="25%" />

              {/* Dynamically generate a <Scatter> omponent for each series */}
              {allPromptsTotalData.map((series) => (
                <Scatter
                  key={series.name}
                  name={series.name}
                  data={series.data}
                  fill={series.color}
                  line
                />
              ))}

              <ChartTooltip content={
                <ChartTooltipContent
                  hideLabel
                  formatter={(value, name, item) => {
                    // `item.payload` holds the full data object for the hovered point
                    const point = item.payload

                    return (
                      <div className="flex w-full items-center justify-between gap-4">
                        <span className="text-muted-foreground">{name}</span>
                        <span className="font-mono font-medium tabular-nums">
                          {name === "Date"
                            ? formatDateToHours(Number(value))
                            : `${formatCompactNumber(Number(value))}`}
                        </span>
                      </div>
                    )
                  }}
                />
              } />
            </ScatterChart>
          </ChartContainer>
        </CardContent>
      </Card>
    </div>
  )
}