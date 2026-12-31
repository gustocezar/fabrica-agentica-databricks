using Microsoft.AnalysisServices.Tabular;

if (args.Length != 2)
    return 2;

try
{
    var json = File.ReadAllText(args[0]);
    var database = JsonSerializer.DeserializeDatabase(json);
    if (database?.Model is null)
        return 2;

    Directory.CreateDirectory(args[1]);
    TmdlSerializer.SerializeDatabaseToFolder(database, args[1]);
    TmdlSerializer.DeserializeDatabaseFromFolder(args[1]);
    return 0;
}
catch (Exception)
{
    Console.Error.WriteLine("A definição do modelo não pôde ser convertida em TMDL.");
    return 2;
}
