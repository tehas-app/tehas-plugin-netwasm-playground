using System;
using System.Collections.Generic;
using System.Text.Json;

// A small document graph, written by the writer and read back by the
// document DOM: System.Text.Json's reader, writer and DOM all run.

var options = new JsonSerializerOptions { WriteIndented = false };
var rows = new List<Dictionary<string, object>>();
for (var i = 0; i < 8; i++)
{
    rows.Add(new Dictionary<string, object>
    {
        ["name"] = $"row-{i}",
        ["score"] = i * i,
        ["tags"] = new[] { "alpha", "beta", "gamma" },
    });
}

string json = JsonSerializer.Serialize(rows, options);
JsonDocument document = JsonDocument.Parse(json);
int scores = 0;
foreach (JsonElement row in document.RootElement.EnumerateArray())
{
    scores += row.GetProperty("score").GetInt32();
}

Console.WriteLine($"rows: {document.RootElement.GetArrayLength()}");
Console.WriteLine($"sum: {scores}");
