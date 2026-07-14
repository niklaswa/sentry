import {UserFixture} from 'sentry-fixture/user';

import {render, screen, userEvent, waitFor} from 'sentry-test/reactTestingLibrary';

import {addErrorMessage, addSuccessMessage} from 'sentry/actionCreators/indicator';
import {ConfigStore} from 'sentry/stores/configStore';

import {GiftRecurringCredits} from 'admin/views/giftRecurringCredits';

jest.mock('sentry/actionCreators/indicator');

describe('GiftRecurringCredits', () => {
  beforeEach(() => {
    ConfigStore.set(
      'user',
      UserFixture({isSuperuser: true, permissions: new Set(['billing.admin'])})
    );
    ConfigStore.set('cells', [
      {name: 'us', locality_url: 'https://us.test/api/0/'},
      {name: 'eu', locality_url: 'https://eu.test/api/0/'},
    ]);
    MockApiClient.addMockResponse({
      url: '/billing-config/',
      body: {
        category_info: {
          '1': {
            api_name: 'errors',
            billed_category: 1,
            display_name: 'Errors',
            name: 'errors',
            name_singular: 'error',
            order: 1,
            product_name: 'Error Tracking',
            singular: 'error',
            tally_type: 1,
          },
          '7': {
            api_name: 'replays',
            billed_category: 7,
            display_name: 'Replays',
            name: 'replays',
            name_singular: 'replay',
            order: 7,
            product_name: 'Session Replay',
            singular: 'replay',
            tally_type: 1,
          },
          '24': {
            api_name: 'logBytes',
            billed_category: 24,
            display_name: 'Logs',
            name: 'log_bytes',
            name_singular: 'log_byte',
            order: 24,
            product_name: 'Logs',
            singular: 'log byte',
            tally_type: 1,
          },
          '13': {
            api_name: 'monitorSeats',
            billed_category: 13,
            display_name: 'Cron Monitors',
            name: 'monitor_seats',
            name_singular: 'monitor_seat',
            order: 13,
            product_name: 'Cron Monitoring',
            singular: 'monitor seat',
            tally_type: 1,
          },
        },
        outcomes: {},
        reason_codes: {},
      },
    });
  });

  afterEach(() => {
    MockApiClient.clearMockResponses();
  });

  async function fillRequiredFields() {
    await userEvent.type(screen.getByLabelText(/Amount per billing period/), '5000');
    await userEvent.type(screen.getByLabelText(/Ticket URL/), 'http://t/1');
    await userEvent.type(screen.getByLabelText('Notes:'), 'note');
  }

  it('submits a gift from textarea tokens, treating numeric tokens as org ids', async () => {
    const postMock = MockApiClient.addMockResponse({
      url: '/_admin/cells/us/gift-recurring-credits/',
      method: 'POST',
      body: {
        results: [
          {
            id: 12345,
            slug: 'acme',
            status: 'created',
            code: null,
            plan: 'am3_team',
            existingGift: {
              amount: 2000,
              periodStart: '2025-06-01',
              periodEnd: '2025-08-01',
            },
            periodStart: '2025-07-01',
            periodEnd: '2025-10-01',
            creditId: null,
          },
          {
            id: null,
            slug: 'beta-org',
            status: 'error',
            code: 'unknown-org',
            plan: null,
            existingGift: null,
            periodStart: null,
            periodEnd: null,
            creditId: null,
          },
        ],
      },
    });

    render(<GiftRecurringCredits />);
    await fillRequiredFields();
    await userEvent.type(
      screen.getByLabelText(/Target organizations/),
      '12345, beta-org'
    );

    await userEvent.click(screen.getByTestId('gift-submit'));

    await waitFor(() => expect(postMock).toHaveBeenCalled());
    expect(postMock).toHaveBeenCalledWith(
      '/_admin/cells/us/gift-recurring-credits/',
      expect.objectContaining({
        method: 'POST',
        data: expect.objectContaining({
          orgs: [{id: 12345}, {slug: 'beta-org'}],
          dataCategory: 'replay',
          amount: 5000,
          billingPeriods: 3,
        }),
      })
    );

    // The per-org results render, including the typed error code.
    const results = await screen.findByTestId('results');
    expect(results).toHaveTextContent('created');
    expect(results).toHaveTextContent('unknown-org');
    expect(results).toHaveTextContent('beta-org');

    // The org with an existing gift is flagged, and a summary warns that
    // gifting overwrites rather than stacks.
    expect(screen.getByTestId('existing-gift-warning')).toHaveTextContent(
      '1 of 2 orgs already have an active recurring gift'
    );

    // The override shows the current gift (before) next to the new one (after).
    expect(results).toHaveTextContent('2,000/mo ×2');
    expect(results).toHaveTextContent('5,000/mo ×3');

    // The org's plan shows, and its slug links to the admin customer page.
    expect(results).toHaveTextContent('am3_team');
    expect(screen.getByRole('link', {name: 'acme'})).toHaveAttribute(
      'href',
      '/_admin/customers/acme/'
    );

    // Orgs not found in the queried region are collected into a callout that
    // names the region and lists them, so the operator can re-run elsewhere.
    expect(screen.getByTestId('not-in-region-warning')).toHaveTextContent(
      '1 of 2 orgs were not found in the us region'
    );
    expect(screen.getByTestId('not-in-region-warning')).toHaveTextContent('beta-org');
  });

  it('surfaces the backend error message when the request is rejected', async () => {
    // The org cap now lives only on the backend; its rejection is shown verbatim.
    MockApiClient.addMockResponse({
      url: '/_admin/cells/us/gift-recurring-credits/',
      method: 'POST',
      statusCode: 400,
      body: {orgs: ['Ensure this field has no more than 10000 elements.']},
    });

    render(<GiftRecurringCredits />);
    await fillRequiredFields();
    await userEvent.type(screen.getByLabelText(/Target organizations/), 'acme');
    await userEvent.click(screen.getByTestId('gift-submit'));

    await waitFor(() =>
      expect(addErrorMessage).toHaveBeenCalledWith(
        'Ensure this field has no more than 10000 elements.'
      )
    );
  });

  it('accepts a single-column CSV without a delimiter-detection error', async () => {
    const postMock = MockApiClient.addMockResponse({
      url: '/_admin/cells/us/gift-recurring-credits/',
      method: 'POST',
      body: {results: []},
    });

    render(<GiftRecurringCredits />);
    await fillRequiredFields();

    // A one-column CSV has no delimiter to auto-detect; it must still parse.
    const csv = ['org_id', '987', '555'].join('\n');
    const file = new File([csv], 'ids.csv', {type: 'text/csv'});
    // jsdom's File lacks Blob#text().
    Object.defineProperty(file, 'text', {value: () => Promise.resolve(csv)});
    await userEvent.upload(screen.getByLabelText('csv-upload'), file);

    expect(await screen.findByText(/ids\.csv: 2 orgs/)).toBeInTheDocument();
    expect(addErrorMessage).not.toHaveBeenCalled();

    await userEvent.click(screen.getByTestId('gift-submit'));

    await waitFor(() => expect(postMock).toHaveBeenCalled());
    expect(postMock).toHaveBeenCalledWith(
      '/_admin/cells/us/gift-recurring-credits/',
      expect.objectContaining({
        data: expect.objectContaining({orgs: [{id: 987}, {id: 555}]}),
      })
    );
  });

  it('merges CSV rows with id precedence', async () => {
    const postMock = MockApiClient.addMockResponse({
      url: '/_admin/cells/us/gift-recurring-credits/',
      method: 'POST',
      body: {results: []},
    });

    render(<GiftRecurringCredits />);
    await fillRequiredFields();

    const csv = ['org_id,org_slug', '987,acme', ',beta-org', '555,'].join('\n');
    const file = new File([csv], 'orgs.csv', {type: 'text/csv'});
    // jsdom's File lacks Blob#text().
    Object.defineProperty(file, 'text', {value: () => Promise.resolve(csv)});
    await userEvent.upload(screen.getByLabelText('csv-upload'), file);

    expect(await screen.findByText(/orgs\.csv: 3 orgs/)).toBeInTheDocument();

    await userEvent.click(screen.getByTestId('gift-submit'));

    await waitFor(() => expect(postMock).toHaveBeenCalled());
    expect(postMock).toHaveBeenCalledWith(
      '/_admin/cells/us/gift-recurring-credits/',
      expect.objectContaining({
        data: expect.objectContaining({
          orgs: [{id: 987, slug: 'acme'}, {slug: 'beta-org'}, {id: 555}],
        }),
      })
    );
  });

  it('submits a gift and shows the created result', async () => {
    const postMock = MockApiClient.addMockResponse({
      url: '/_admin/cells/us/gift-recurring-credits/',
      method: 'POST',
      body: {
        results: [
          {
            id: 1,
            slug: 'acme',
            status: 'created',
            code: null,
            plan: 'am3_business',
            existingGift: null,
            periodStart: '2025-07-01',
            periodEnd: '2025-10-01',
            creditId: 42,
          },
        ],
      },
    });

    render(<GiftRecurringCredits />);
    await fillRequiredFields();
    await userEvent.type(screen.getByLabelText(/Target organizations/), 'acme');

    await userEvent.click(screen.getByTestId('gift-submit'));

    await waitFor(() => expect(postMock).toHaveBeenCalled());
    expect(postMock).toHaveBeenCalledWith(
      '/_admin/cells/us/gift-recurring-credits/',
      expect.objectContaining({
        data: expect.objectContaining({orgs: [{slug: 'acme'}]}),
      })
    );
    expect(await screen.findByTestId('results')).toHaveTextContent('created');
  });

  it('converts byte-category amounts from GB to bytes', async () => {
    const postMock = MockApiClient.addMockResponse({
      url: '/_admin/cells/us/gift-recurring-credits/',
      method: 'POST',
      body: {results: []},
    });

    render(<GiftRecurringCredits />);
    await userEvent.click(screen.getByRole('button', {name: /Data Category/}));
    await userEvent.click(screen.getByRole('option', {name: 'Logs'}));

    expect(screen.getByText('Amount per billing period (GB):')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText(/Amount per billing period/), '5');
    await userEvent.type(screen.getByLabelText(/Ticket URL/), 'http://t/1');
    await userEvent.type(screen.getByLabelText('Notes:'), 'note');
    await userEvent.type(screen.getByLabelText(/Target organizations/), 'acme');

    await userEvent.click(screen.getByTestId('gift-submit'));

    await waitFor(() => expect(postMock).toHaveBeenCalled());
    expect(postMock).toHaveBeenCalledWith(
      '/_admin/cells/us/gift-recurring-credits/',
      expect.objectContaining({
        data: expect.objectContaining({
          dataCategory: 'log_byte',
          amount: 5_000_000_000,
        }),
      })
    );
  });

  it('rejects a CSV without identifier columns', async () => {
    render(<GiftRecurringCredits />);

    const file = new File(['foo,bar\n1,2'], 'bad.csv', {type: 'text/csv'});
    // jsdom's File lacks Blob#text().
    Object.defineProperty(file, 'text', {value: () => Promise.resolve('foo,bar\n1,2')});
    await userEvent.upload(screen.getByLabelText('csv-upload'), file);

    await waitFor(() =>
      expect(addErrorMessage).toHaveBeenCalledWith(
        'CSV must have an org_id and/or org_slug column.'
      )
    );
    expect(screen.queryByText(/bad\.csv/)).not.toBeInTheDocument();
  });

  it('allows submitting without a ticket URL', async () => {
    const postMock = MockApiClient.addMockResponse({
      url: '/_admin/cells/us/gift-recurring-credits/',
      method: 'POST',
      body: {results: []},
    });

    render(<GiftRecurringCredits />);
    await userEvent.type(screen.getByLabelText(/Amount per billing period/), '5000');
    await userEvent.type(screen.getByLabelText('Notes:'), 'note');
    await userEvent.type(screen.getByLabelText(/Target organizations/), 'acme');

    await userEvent.click(screen.getByTestId('gift-submit'));

    await waitFor(() => expect(postMock).toHaveBeenCalled());
    expect(postMock).toHaveBeenCalledWith(
      '/_admin/cells/us/gift-recurring-credits/',
      expect.objectContaining({data: expect.objectContaining({ticketUrl: ''})})
    );
  });

  it('disables submission without billing.admin', async () => {
    ConfigStore.set('user', UserFixture({isSuperuser: true, permissions: new Set()}));

    render(<GiftRecurringCredits />);
    await fillRequiredFields();
    await userEvent.type(screen.getByLabelText(/Target organizations/), 'acme');

    expect(screen.getByText('Requires billing admin permissions.')).toBeInTheDocument();
    expect(screen.getByTestId('gift-submit')).toBeDisabled();
  });

  it('previews the billing period schedule, counting the current period', async () => {
    render(<GiftRecurringCredits />);

    // Default of 3 periods: the current period plus the next two, then a stop.
    const preview = await screen.findByTestId('schedule-preview');
    expect(preview).toHaveTextContent('This billing period');
    expect(preview).toHaveTextContent('starts now, applied immediately');
    expect(preview).toHaveTextContent('Next billing period');
    expect(preview).toHaveTextContent('About 2 months from now');
    expect(preview).toHaveTextContent('Every billing period after these 3 gets nothing');
    // The current period is one of the three, not an extra on top.
    expect(preview).not.toHaveTextContent('About 3 months from now');
    // Use-it-or-lose-it is called out so it isn't read as a bankable pool.
    expect(screen.getByTestId('no-rollover-note')).toHaveTextContent(
      "Unused credits don't roll over"
    );
  });

  it('shifts the schedule to the next period when the current one is skipped', async () => {
    render(<GiftRecurringCredits />);

    await userEvent.click(screen.getByLabelText(/Skip the current billing period/));

    const preview = screen.getByTestId('schedule-preview');
    // The first gifted period is the next one, not the current in-progress one.
    expect(preview).toHaveTextContent('Next billing period');
    expect(preview).toHaveTextContent('the first gifted period');
    expect(preview).toHaveTextContent('The current billing period is skipped');
    // Nothing is applied to the current period.
    expect(preview).not.toHaveTextContent('This billing period');
    expect(preview).not.toHaveTextContent('starts now, applied immediately');
    // 3 periods, shifted out one month each: next, +2, +3.
    expect(preview).toHaveTextContent('About 3 months from now');
  });

  it('sends skipCurrentPeriod when the box is checked', async () => {
    const postMock = MockApiClient.addMockResponse({
      url: '/_admin/cells/us/gift-recurring-credits/',
      method: 'POST',
      body: {results: []},
    });

    render(<GiftRecurringCredits />);
    await fillRequiredFields();
    await userEvent.type(screen.getByLabelText(/Target organizations/), 'acme');
    await userEvent.click(screen.getByLabelText(/Skip the current billing period/));

    await userEvent.click(screen.getByTestId('gift-submit'));

    await waitFor(() => expect(postMock).toHaveBeenCalled());
    expect(postMock).toHaveBeenCalledWith(
      '/_admin/cells/us/gift-recurring-credits/',
      expect.objectContaining({
        data: expect.objectContaining({skipCurrentPeriod: true}),
      })
    );
  });

  it('lets the billing period field be cleared without inserting a leading zero', async () => {
    render(<GiftRecurringCredits />);

    const periodsInput = screen.getByLabelText<HTMLInputElement>(
      'How many monthly billing periods?'
    );
    await userEvent.clear(periodsInput);

    // Empty stays empty (not coerced to 0), and the preview hides until a value.
    expect(periodsInput).toHaveValue(null);
    expect(screen.queryByTestId('schedule-preview')).not.toBeInTheDocument();

    await userEvent.type(periodsInput, '5');
    expect(periodsInput).toHaveValue(5);
    expect(screen.getByTestId('schedule-preview')).toHaveTextContent(
      'for 5 monthly periods.'
    );
  });

  it('blocks submission of a fractional billing period', async () => {
    render(<GiftRecurringCredits />);
    await fillRequiredFields();
    await userEvent.type(screen.getByLabelText(/Target organizations/), 'acme');

    const periodsInput = screen.getByLabelText('How many monthly billing periods?');
    await userEvent.clear(periodsInput);
    await userEvent.type(periodsInput, '3.5');

    // A non-integer count has no schedule and cannot be submitted; the backend
    // only accepts whole periods, so we never let it be POSTed.
    expect(screen.queryByTestId('schedule-preview')).not.toBeInTheDocument();
    expect(screen.getByTestId('gift-submit')).toBeDisabled();
  });

  it('clears a prior CSV upload when a later upload fails to parse', async () => {
    render(<GiftRecurringCredits />);
    await fillRequiredFields();

    const goodCsv = ['org_id', '987', '555'].join('\n');
    const goodFile = new File([goodCsv], 'good.csv', {type: 'text/csv'});
    // jsdom's File lacks Blob#text().
    Object.defineProperty(goodFile, 'text', {value: () => Promise.resolve(goodCsv)});
    await userEvent.upload(screen.getByLabelText('csv-upload'), goodFile);
    expect(await screen.findByText(/good\.csv: 2 orgs/)).toBeInTheDocument();

    // A second upload that fails validation must not leave the first file's
    // orgs silently attached to the next submission.
    const badCsv = 'foo,bar\n1,2';
    const badFile = new File([badCsv], 'bad.csv', {type: 'text/csv'});
    Object.defineProperty(badFile, 'text', {value: () => Promise.resolve(badCsv)});
    await userEvent.upload(screen.getByLabelText('csv-upload'), badFile);

    await waitFor(() =>
      expect(addErrorMessage).toHaveBeenCalledWith(
        'CSV must have an org_id and/or org_slug column.'
      )
    );
    expect(screen.queryByText(/good\.csv/)).not.toBeInTheDocument();
    expect(screen.getByText('0 unique target orgs')).toBeInTheDocument();
  });

  it('defaults to a dry run and previews without creating credits', async () => {
    const postMock = MockApiClient.addMockResponse({
      url: '/_admin/cells/us/gift-recurring-credits/',
      method: 'POST',
      body: {
        results: [{id: 1, slug: 'acme', status: 'dry-run-ok', code: null, plan: null}],
      },
    });

    render(<GiftRecurringCredits />);
    await fillRequiredFields();
    await userEvent.type(screen.getByLabelText(/Target organizations/), 'acme');

    // The checkbox defaults on, so the submit button offers a dry run.
    expect(screen.getByTestId('gift-submit')).toHaveTextContent('Run Dry Run');
    await userEvent.click(screen.getByTestId('gift-submit'));

    await waitFor(() => expect(postMock).toHaveBeenCalled());
    expect(postMock).toHaveBeenCalledWith(
      '/_admin/cells/us/gift-recurring-credits/',
      expect.objectContaining({data: expect.objectContaining({dryRun: true})})
    );
  });

  it('reports the dry-run mode the request was sent with, not the live checkbox', async () => {
    MockApiClient.addMockResponse({
      url: '/_admin/cells/us/gift-recurring-credits/',
      method: 'POST',
      body: {
        results: [
          {
            id: 1,
            slug: 'acme',
            status: 'dry-run-ok',
            code: null,
            plan: 'am3_business',
            existingGift: null,
            periodStart: '2025-07-01',
            periodEnd: '2025-10-01',
            creditId: null,
          },
        ],
      },
      // Hold the response so the checkbox can be toggled while it's in flight.
      asyncDelay: 50,
    });

    render(<GiftRecurringCredits />);
    await fillRequiredFields();
    await userEvent.type(screen.getByLabelText(/Target organizations/), 'acme');

    // Submit as a dry run, then flip to a real gift before the response lands.
    await userEvent.click(screen.getByTestId('gift-submit'));
    await userEvent.click(screen.getByLabelText(/Dry run/));

    // The toast reflects the dry run that was actually sent, not the new state.
    await waitFor(() =>
      expect(addSuccessMessage).toHaveBeenCalledWith('Dry run passed for 1 orgs.')
    );
    expect(addSuccessMessage).not.toHaveBeenCalledWith(
      'Gifted recurring credits to 1 orgs.'
    );
  });

  it('shows a single-period gift as just the current period', async () => {
    render(<GiftRecurringCredits />);

    const periodsInput = screen.getByLabelText('How many monthly billing periods?');
    await userEvent.clear(periodsInput);
    await userEvent.type(periodsInput, '1');

    const preview = screen.getByTestId('schedule-preview');
    expect(preview).toHaveTextContent('This billing period');
    expect(preview).toHaveTextContent('for 1 monthly period.');
    // No future periods when only the current one is gifted.
    expect(preview).not.toHaveTextContent('Next billing period');
    expect(preview).toHaveTextContent('Every billing period after these 1 gets nothing');
  });
});
