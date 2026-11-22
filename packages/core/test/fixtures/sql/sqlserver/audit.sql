CREATE TABLE [dbo].[Audit] (
  [Id] INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
  [Message] NVARCHAR(400) NULL
);
GO
SELECT TOP 10 [Id], [Message]
FROM [dbo].[Audit]
WHERE [Id] = @id;
