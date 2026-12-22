import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "~/components/ui/card";
import { Label } from "~/components/ui/label";
import { useEffect, useState } from "react";
import { DateSelector } from "~/components/ui/DateSelector";
import { Combobox, ComboboxEmpty, ComboboxInput, ComboboxItem, ComboboxList } from "~/components/ui/combobox";
import { ComboboxContent } from "~/components/ui/combobox";
import { ChartContainer, ChartTooltip, ChartTooltipContent } from "~/components/ui/chart";
import { CartesianGrid, Legend, Scatter, ScatterChart, Tooltip, XAxis, YAxis } from "recharts";
import { scaleSequential } from "d3-scale";
import { interpolateWarm } from 'd3-scale-chromatic';


type DataManifest = {
  folders: {
    name: string
    files: string[]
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
  return new Date(unixTime).toTimeString().split(' ')[0]; // Returns only the time part
};

async function fetchPromptCSV(url: string, index:number): Promise<Prompt> {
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

      
    return {answer, frequencies}
  });

  answers.sort((a, b) => {return b.frequencies[b.frequencies.length - 1] - a.frequencies[a.frequencies.length - 1]});

  let timestampAnswers:number[] = []
      
  for(let i = 0; i < timestamps.length; i++) {
    const totalAtTimestamp = answers.reduce((sum:number, answer) => {
      return sum + (answer.frequencies[i] || 0)
    }, 0)

    timestampAnswers.push(totalAtTimestamp)
  }

  return { prompt, timestamps, answers, timestampTotals: timestampAnswers };

}

export default function Home() {
  const [folders, setFolders] = useState<string[]>([])
  const [date, setDate] = useState<Date | undefined>(new Date())

  const [prompts, setPrompts] = useState<Prompt[]>([])

  const [selectedPrompt, setSelectedPrompt] = useState<Prompt | null>(null)
  const [promptChartData, setPromptChartData] = useState<{timestamp: number, value: number}[]>([])
  const [allPromptsTotalData, setAllPromptsTotalData] = useState<{name: string, color:string, data: {x:number, y:number}[]}[]>([])

  const promptColors = scaleSequential<string>(interpolateWarm).domain([0, 6]);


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
      })
      .catch((error) => console.error(error))
  }, [])

  const handleDateChange = (date: Date | undefined) => {
    setDate(date)
  }

  useEffect(() => {

    const loadDateData = async () => {
      //Load the data for the selected date
      if (date) {
        const folderName = `${date.getFullYear()}-${(date.getMonth() + 1).toString().padStart(2, "0")}-${date.getDate().toString().padStart(2, "0")}`
        // Load data for the selected date
        const dataUrlBase = `${import.meta.env.BASE_URL}data/${folderName}/`

        let promptsData: Prompt[] = []

        for( let i = 1; i<=7; i++) {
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
          
          return {name: `${index + 1}: ${prompt.prompt}`, color: promptColors(index), data: data}
        }))

        
      }
    }

    loadDateData().catch((error) => console.error(error))

  }, [date])

  useEffect(() => {
    console.log(`Selected prompt: ${selectedPrompt?.prompt}`, selectedPrompt)

    //Load the chart data for the selected prompt
    if (selectedPrompt) {

      const chartData = selectedPrompt.timestamps.map((timestamp, index) => {
        return {
          timestamp,
          value: (selectedPrompt.answers[0].frequencies[index] / (selectedPrompt.timestampTotals[index] || 1)) * 100
        }
      })
      setPromptChartData(chartData)
    }

  }, [selectedPrompt]);

  return (
    <div>
      <DateSelector
        availableDates={folders.map((folder) => {
          const [year, month, day] = folder.split("-").map(Number)
          return new Date(year, month - 1, day)
        })}

        date={date}
        changeDate={handleDateChange}
      />

      <Combobox 
        items={prompts.map(e => e.prompt)} 
        onValueChange={(value) => {
          const selected = prompts.find(e => e.prompt === value)
          setSelectedPrompt(selected ?? null)
        }}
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

      <ChartContainer config={{}}>
        <ScatterChart margin={{ top: 20, right: 20, bottom: 20, left: 20 }}>
          <CartesianGrid strokeDasharray="3 3" />
          
          {/* 3. Set type="number", domain to auto-fit data, and apply tickFormatter */}
          <XAxis
            dataKey="timestamp"
            type="number"
            domain={['auto', 'auto']}
            tickFormatter={formatDateToHours}
            name="Date"
          />
          
          <YAxis dataKey="value" type="number" name="Value" />
          
          <Scatter name="Measurements" data={promptChartData} fill="#8884d8" />

          <Legend position="right"/>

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
          }/>
        </ScatterChart>
      </ChartContainer>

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
          <YAxis type="number" dataKey="y" name="Value" />
          
          {/* <Tooltip cursor={{ strokeDasharray: "3 3" }} /> */}
          <Legend position="right"/>

          {/* Dynamically generate a <Scatter> component for each series */}
          {allPromptsTotalData.map((series) => (
            <Scatter
              key={series.name}
              name={series.name}
              data={series.data}
              fill={series.color}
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
                        : `${Number(value)}`}
                    </span>
                  </div>
                )
              }}
            />
          }/>
        </ScatterChart>
      </ChartContainer>

      {/* <p>test change asdfasdf</p> */}

      
      {/* <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle>Login to your account</CardTitle>
          <CardDescription>
            Enter your email below to login to your account
          </CardDescription>
          <CardAction>
            <Button variant="link">Sign Up</Button>
          </CardAction>
        </CardHeader>
        <CardContent>
          <form>
            <div className="flex flex-col gap-6">
              <div className="grid gap-2">
                <Label htmlFor="email">Email</Label>
                <Input
                  id="email"
                  type="email"
                  placeholder="m@example.com"
                  required
                />
              </div>
              <div className="grid gap-2">
                <div className="flex items-center">
                  <Label htmlFor="password">Password</Label>
                  <a
                    href="#"
                    className="ml-auto inline-block text-sm underline-offset-4 hover:underline"
                  >
                    Forgot your password?
                  </a>
                </div>
                <Input id="password" type="password" required />
              </div>
            </div>
          </form>
        </CardContent>
        <CardFooter className="flex-col gap-2">
          <Button type="submit" className="w-full">
            Login
          </Button>
          <Button variant="outline" className="w-full">
            Login with Google
          </Button>
        </CardFooter>
      </Card> */}
    </div>
  )
}